import { App, Modal, Notice, ButtonComponent } from "obsidian";
import { YandexDiskClient } from "./yandex-disk-client";

/** Browse and pick an existing folder on Yandex.Disk, or create a new one, instead of typing a path by hand. */
export class FolderPickerModal extends Modal {
	private client: YandexDiskClient;
	private currentPath: string;
	private onSelect: (path: string) => void;

	constructor(app: App, client: YandexDiskClient, initialPath: string, onSelect: (path: string) => void) {
		super(app);
		this.client = client;
		this.currentPath = this.normalize(initialPath);
		this.onSelect = onSelect;
	}

	private normalize(path: string): string {
		const trimmed = (path || "/").trim();
		return trimmed.startsWith("/") ? trimmed.replace(/\/+$/, "") || "/" : `/${trimmed}`;
	}

	onOpen() {
		this.render();
	}

	private async render() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("obsyadisk-folder-picker");

		contentEl.createEl("h2", { text: "Выбор папки на Яндекс.Диске" });

		const crumbsEl = contentEl.createDiv({ cls: "obsyadisk-folder-crumbs" });
		this.renderBreadcrumbs(crumbsEl);

		const listEl = contentEl.createDiv({ cls: "obsyadisk-folder-list" });
		listEl.setText("Загрузка...");

		let folders: Array<{ name: string; path: string }> = [];
		let loadError: string | null = null;
		try {
			const resource = await this.client.getResource(this.currentPath, 500);
			const items = resource?._embedded?.items ?? [];
			folders = items
				.filter((i) => i.type === "dir")
				.map((i) => ({ name: i.name, path: this.stripDiskPrefix(i.path) }))
				.sort((a, b) => a.name.localeCompare(b.name));
		} catch (e) {
			loadError = (e as Error).message;
		}

		listEl.empty();
		if (loadError) {
			listEl.createEl("p", { text: `Не удалось загрузить список папок: ${loadError}`, cls: "obsyadisk-folder-empty" });
		} else if (folders.length === 0) {
			listEl.createEl("p", { text: "Подпапок нет.", cls: "obsyadisk-folder-empty" });
		} else {
			for (const f of folders) {
				const row = listEl.createDiv({ cls: "obsyadisk-folder-row" });
				row.createEl("span", { text: `📁 ${f.name}` });
				row.onclick = () => {
					this.currentPath = f.path;
					this.render();
				};
			}
		}

		this.renderCreateFolder(contentEl);
		this.renderFooter(contentEl);
	}

	private stripDiskPrefix(path: string): string {
		return path.startsWith("disk:") ? path.slice(5) : path;
	}

	private renderBreadcrumbs(container: HTMLElement) {
		const segments = this.currentPath.split("/").filter(Boolean);
		const rootCrumb = container.createEl("span", { text: "Диск", cls: "obsyadisk-folder-crumb" });
		rootCrumb.onclick = () => {
			this.currentPath = "/";
			this.render();
		};
		let acc = "";
		for (const seg of segments) {
			acc += `/${seg}`;
			container.createEl("span", { text: " / " });
			const pathAtCrumb = acc;
			const crumb = container.createEl("span", { text: seg, cls: "obsyadisk-folder-crumb" });
			crumb.onclick = () => {
				this.currentPath = pathAtCrumb;
				this.render();
			};
		}
	}

	private renderCreateFolder(container: HTMLElement) {
		const row = container.createDiv({ cls: "obsyadisk-folder-create" });
		const formEl = row.createDiv({ cls: "obsyadisk-folder-create-form" });
		formEl.style.display = "none";

		const nameInput = formEl.createEl("input", {
			type: "text",
			placeholder: "Имя новой папки",
			cls: "obsyadisk-folder-create-input",
		});

		const createBtn = new ButtonComponent(formEl).setButtonText("Создать").onClick(async () => {
			const name = nameInput.value.trim();
			if (!name) return;
			const base = this.currentPath === "/" ? "" : this.currentPath;
			const newPath = `${base}/${name}`;
			try {
				await this.client.mkdir(newPath);
				this.currentPath = newPath;
				this.render();
			} catch (e) {
				new Notice(`ObsYaDisk: Не удалось создать папку — ${(e as Error).message}`);
			}
		});
		nameInput.addEventListener("keydown", (e) => {
			if (e.key === "Enter") createBtn.buttonEl.click();
		});

		new ButtonComponent(row).setButtonText("+ Новая папка").onClick(() => {
			const showing = formEl.style.display !== "none";
			formEl.style.display = showing ? "none" : "flex";
			if (!showing) nameInput.focus();
		});
	}

	private renderFooter(container: HTMLElement) {
		const footer = container.createDiv({ cls: "obsyadisk-folder-footer" });
		footer.createEl("code", { text: this.currentPath, cls: "obsyadisk-folder-current" });
		new ButtonComponent(footer)
			.setButtonText("Выбрать эту папку")
			.setCta()
			.onClick(() => {
				this.onSelect(this.currentPath);
				this.close();
			});
	}

	onClose() {
		this.contentEl.empty();
	}
}
