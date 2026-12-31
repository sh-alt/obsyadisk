import { App, Modal, Notice } from "obsidian";
import { SyncAction } from "./types";
import { SyncEngine } from "./sync-engine";
import { applyMergeChoices, MergeChoice, TextMergeBlock } from "./text-merge";

type ConflictAction = Extract<SyncAction, { type: "conflict" }>;

interface ChoiceButton {
	choice: MergeChoice;
	label: string;
}

const CHOICE_BUTTONS: ChoiceButton[] = [
	{ choice: "current", label: "Оставить текущее" },
	{ choice: "incoming", label: "Оставить входящее" },
	{ choice: "both-current-first", label: "Применить оба — текущее первое" },
	{ choice: "both-incoming-first", label: "Применить оба — входящее первое" },
];

export class MergeModal extends Modal {
	private choices = new Map<number, MergeChoice>();
	private previewEl: HTMLElement | null = null;
	private applyButtonEl: HTMLButtonElement | null = null;
	private applying = false;

	constructor(
		app: App,
		private conflict: ConflictAction,
		private syncEngine: SyncEngine,
		private onResolved: () => void
	) {
		super(app);
	}

	onOpen() {
		this.modalEl.addClass("obsyadisk-merge-modal-wide");
		this.render();
	}

	private render() {
		const { contentEl } = this;
		contentEl.empty();
		this.previewEl = null;
		this.applyButtonEl = null;

		const merge = this.conflict.merge;
		if (!merge) {
			contentEl.createEl("h2", { text: `Merge: ${this.conflict.path}` });
			contentEl.createEl("p", { text: "Для этого конфликта текстовое слияние недоступно." });
			return;
		}

		contentEl.createEl("h2", { text: `Merge: ${this.conflict.path}` });
		const description = merge.mode === "three-way"
			? "Непересекающиеся изменения уже объединены. Выберите решение для каждого оставшегося блока."
			: "Общая базовая версия неизвестна. Автоматическое слияние невозможно: выберите, как расположить версии целого файла.";
		contentEl.createEl("p", { text: description, cls: "obsyadisk-merge-description" });

		let conflictNumber = 0;
		for (let index = 0; index < merge.blocks.length; index++) {
			const block = merge.blocks[index];
			if (block.kind === "conflict") {
				conflictNumber++;
				this.renderConflictBlock(contentEl, block, index, conflictNumber);
			}
		}

		contentEl.createEl("h3", { text: "Предпросмотр результата" });
		this.previewEl = contentEl.createEl("pre", { cls: "obsyadisk-merge-preview" });

		const actionsEl = contentEl.createDiv({ cls: "obsyadisk-merge-actions" });
		this.applyButtonEl = actionsEl.createEl("button", {
			text: "Применить merge",
			cls: "mod-cta",
		});
		this.applyButtonEl.onclick = () => void this.apply();
		const cancelButton = actionsEl.createEl("button", { text: "Отмена" });
		cancelButton.onclick = () => this.close();

		this.updatePreview();
	}

	private renderConflictBlock(container: HTMLElement, block: Extract<TextMergeBlock, { kind: "conflict" }>, index: number, conflictNumber: number) {
		const blockEl = container.createDiv({ cls: "obsyadisk-merge-block" });
		blockEl.createEl("h3", { text: `Конфликтный блок ${conflictNumber}` });

		const versionsEl = blockEl.createDiv({ cls: "obsyadisk-merge-versions" });
		this.renderVersion(versionsEl, "Базовая", block.base, "base");
		this.renderVersion(versionsEl, "Текущая", block.current, "current");
		this.renderVersion(versionsEl, "Входящая", block.incoming, "incoming");

		const buttonsEl = blockEl.createDiv({ cls: "obsyadisk-merge-choice-buttons" });
		for (const definition of CHOICE_BUTTONS) {
			const button = buttonsEl.createEl("button", { text: definition.label });
			if (this.choices.get(index) === definition.choice) button.addClass("obsyadisk-merge-choice-selected");
			button.onclick = () => {
				this.choices.set(index, definition.choice);
				for (const sibling of Array.from(buttonsEl.querySelectorAll("button"))) {
					sibling.removeClass("obsyadisk-merge-choice-selected");
				}
				button.addClass("obsyadisk-merge-choice-selected");
				this.updatePreview();
			};
		}
	}

	private renderVersion(container: HTMLElement, title: string, text: string, side: string) {
		const versionEl = container.createDiv({ cls: `obsyadisk-merge-version obsyadisk-merge-${side}` });
		versionEl.createEl("strong", { text: title });
		versionEl.createEl("pre", { text: text || "(пусто)", cls: "obsyadisk-merge-version-text" });
	}

	private conflictIndexes(): number[] {
		const merge = this.conflict.merge;
		if (!merge) return [];
		const indexes: number[] = [];
		for (let index = 0; index < merge.blocks.length; index++) {
			if (merge.blocks[index].kind === "conflict") indexes.push(index);
		}
		return indexes;
	}

	private updatePreview() {
		const merge = this.conflict.merge;
		if (!merge || !this.previewEl || !this.applyButtonEl) return;

		const unresolved = this.conflictIndexes().filter((index) => !this.choices.has(index));
		if (unresolved.length > 0) {
			const conflictIndexes = this.conflictIndexes();
			this.previewEl.setText(`Выберите решение для блоков: ${unresolved.map((index) => conflictIndexes.indexOf(index) + 1).join(", ")}`);
			this.applyButtonEl.disabled = true;
			return;
		}

		try {
			const mergedText = merge.clean && merge.mergedText !== null
				? merge.mergedText
				: applyMergeChoices(merge, this.choices);
			this.previewEl.setText(mergedText);
			this.applyButtonEl.disabled = this.applying;
		} catch (e) {
			this.previewEl.setText(`Не удалось построить результат: ${(e as Error).message}`);
			this.applyButtonEl.disabled = true;
		}
	}

	private async apply() {
		const merge = this.conflict.merge;
		if (!merge || this.applying) return;
		let mergedText: string;
		try {
			mergedText = merge.clean && merge.mergedText !== null
				? merge.mergedText
				: applyMergeChoices(merge, this.choices);
		} catch (e) {
			new Notice(`ObsYaDisk: ${(e as Error).message}`);
			return;
		}

		this.applying = true;
		this.updatePreview();
		try {
			await this.syncEngine.resolveMergedConflict(this.conflict, mergedText);
			this.close();
			this.onResolved();
		} catch (e) {
			console.error("ObsYaDisk: Merge resolution failed:", e);
			new Notice(`ObsYaDisk: Не удалось применить merge — ${(e as Error).message}`);
			this.applying = false;
			this.updatePreview();
		}
	}

	onClose() {
		this.contentEl.empty();
	}
}
