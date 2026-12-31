import { App, Modal, ButtonComponent, Notice } from "obsidian";
import { SyncAction } from "./types";
import { SyncEngine } from "./sync-engine";
import { DiffModal } from "./diff-modal";
import { MergeModal } from "./merge-modal";

type ConflictAction = Extract<SyncAction, { type: "conflict" }>;

export class ConflictModal extends Modal {
	private conflicts: ConflictAction[];
	private syncEngine: SyncEngine;
	private onComplete: () => void;
	private onCancel: () => void;
	private resolvedPaths = new Set<string>();
	private resolving = false;
	private completed = false;

	constructor(
		app: App,
		conflicts: SyncAction[],
		syncEngine: SyncEngine,
		onComplete: () => void,
		onCancel?: () => void
	) {
		super(app);
		this.conflicts = conflicts.filter((conflict): conflict is ConflictAction => conflict.type === "conflict");
		this.syncEngine = syncEngine;
		this.onComplete = onComplete;
		this.onCancel = onCancel ?? (() => undefined);
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("obsyadisk-conflict-modal");

		contentEl.createEl("h2", { text: "ObsYaDisk: Конфликты синхронизации" });
		contentEl.createEl("p", {
			text: `Обнаружено ${this.conflicts.length} конфликтов. Файлы были изменены и локально, и на Яндекс.Диске.`,
			cls: "obsyadisk-conflict-description",
		});

		const listEl = contentEl.createDiv({ cls: "obsyadisk-conflict-list" });

		for (const conflict of this.conflicts) {
			const itemEl = listEl.createDiv({ cls: "obsyadisk-conflict-item" });

			const infoEl = itemEl.createDiv({ cls: "obsyadisk-conflict-info" });
			infoEl.createEl("strong", { text: conflict.path });
			if (conflict.kind === "delete-modify") {
				const deletionText = conflict.deletedSide === "local"
					? "Локально файл удалён, удалённая версия изменена."
					: "На Яндекс.Диске файл удалён, локальная версия изменена.";
				infoEl.createDiv({ text: deletionText, cls: "obsyadisk-conflict-kind" });
			}

			const timesEl = infoEl.createDiv({ cls: "obsyadisk-conflict-times" });
			if (conflict.localModified > 0) {
				timesEl.createEl("span", {
					text: `Локально: ${new Date(conflict.localModified).toLocaleString()}`,
				});
				timesEl.createEl("span", { text: " | " });
			}
			if (conflict.remoteModified > 0) {
				timesEl.createEl("span", {
					text: `Удалённо: ${new Date(conflict.remoteModified).toLocaleString()}`,
				});
			}

			const buttonsEl = itemEl.createDiv({ cls: "obsyadisk-conflict-buttons" });

			if (conflict.kind === "content") {
				new ButtonComponent(buttonsEl)
					.setButtonText("Показать diff")
					.onClick(async () => {
						try {
							const [localText, remoteText] = await Promise.all([
								this.syncEngine.getLocalText(conflict.path),
								this.syncEngine.getRemoteText(conflict.path),
							]);
							new DiffModal(
								this.app,
								conflict.path,
								"remote",
								remoteText,
								localText,
								"Яндекс.Диск",
								"Локальная версия"
							).open();
						} catch (e) {
							new Notice(`ObsYaDisk: Не удалось открыть diff — ${(e as Error).message}`);
						}
					});
			}

			if (conflict.kind === "content" && conflict.merge) {
				new ButtonComponent(buttonsEl)
					.setButtonText(conflict.merge.mode === "three-way" ? "Разрешить merge" : "Сравнить версии")
					.setClass("mod-cta")
					.onClick(() => {
						new MergeModal(this.app, conflict, this.syncEngine, () => {
							this.markResolved(conflict, itemEl, " ✓ Версии объединены");
						}).open();
					});
			}

			const localLabel = conflict.kind === "delete-modify" && conflict.deletedSide === "local"
				? "Оставить текущее (удаление)"
				: "Оставить текущее";
			const remoteLabel = conflict.kind === "delete-modify" && conflict.deletedSide === "remote"
				? "Оставить входящее (удаление)"
				: "Оставить входящее";

			new ButtonComponent(buttonsEl)
				.setButtonText(localLabel)
				.onClick(() => void this.resolveOne(conflict, "local", itemEl, " ✓ Текущая версия сохранена"));

			new ButtonComponent(buttonsEl)
				.setButtonText(remoteLabel)
				.setWarning()
				.onClick(() => void this.resolveOne(conflict, "remote", itemEl, " ✓ Входящая версия применена"));
		}

		// Bulk actions
		const bulkEl = contentEl.createDiv({ cls: "obsyadisk-conflict-bulk" });
		bulkEl.createEl("h3", { text: "Массовые действия" });

		new ButtonComponent(bulkEl)
			.setButtonText("Все — оставить текущие")
			.onClick(() => void this.resolveAll("local"));

		new ButtonComponent(bulkEl)
			.setButtonText("Все — оставить входящие")
			.setWarning()
			.onClick(() => void this.resolveAll("remote"));
	}

	private async resolveOne(
		conflict: ConflictAction,
		resolution: "local" | "remote",
		itemEl: HTMLElement,
		label: string
	): Promise<boolean> {
		if (this.resolving || this.resolvedPaths.has(conflict.path)) return false;
		this.resolving = true;
		itemEl.addClass("obsyadisk-conflict-resolving");
		try {
			await this.syncEngine.resolveConflict(conflict, resolution);
			this.markResolved(conflict, itemEl, label);
			return true;
		} catch (e) {
			console.error("ObsYaDisk: Conflict resolution failed:", e);
			new Notice(`ObsYaDisk: Не удалось разрешить ${conflict.path} — ${(e as Error).message}`);
			return false;
		} finally {
			this.resolving = false;
			itemEl.removeClass("obsyadisk-conflict-resolving");
		}
	}

	private async resolveAll(resolution: "local" | "remote"): Promise<void> {
		if (this.resolving) return;
		const items = Array.from(this.contentEl.querySelectorAll<HTMLElement>(".obsyadisk-conflict-item"));
		for (const conflict of this.conflicts) {
			if (this.resolvedPaths.has(conflict.path)) continue;
			const index = this.conflicts.indexOf(conflict);
			const itemEl = items[index];
			if (!itemEl) continue;
			const label = resolution === "local" ? " ✓ Текущая версия сохранена" : " ✓ Входящая версия применена";
			const resolved = await this.resolveOne(conflict, resolution, itemEl, label);
			if (!resolved) return;
		}
	}

	private markResolved(conflict: ConflictAction, itemEl: HTMLElement, label: string): void {
		if (this.resolvedPaths.has(conflict.path)) return;
		this.resolvedPaths.add(conflict.path);
		itemEl.addClass("obsyadisk-resolved");
		itemEl.createEl("span", { text: label, cls: "obsyadisk-resolved-label" });
		this.checkAllResolved();
	}

	private checkAllResolved() {
		if (this.conflicts.every((conflict) => this.resolvedPaths.has(conflict.path))) {
			this.completed = true;
			this.close();
			this.onComplete();
		}
	}

	onClose() {
		this.contentEl.empty();
		if (!this.completed) this.onCancel();
	}
}
