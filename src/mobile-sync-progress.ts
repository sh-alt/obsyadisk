import { Platform, setIcon } from "obsidian";

export type MobileSyncProgressState =
	| "syncing"
	| "stopping"
	| "stopped"
	| "error"
	| "done";

/** Floating, non-blocking synchronization progress indicator for Obsidian mobile. */
export class MobileSyncProgress {
	private rootEl: HTMLElement | null = null;
	private iconEl: HTMLElement | null = null;
	private statusEl: HTMLElement | null = null;
	private detailEl: HTMLElement | null = null;
	private stopButtonEl: HTMLButtonElement | null = null;
	private hideTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(private onStop: () => void) {}

	show(): void {
		if (!Platform.isMobile) return;
		this.create();
		this.cancelHide();
		this.setState("syncing");
	}

	update(done: number, total: number): void {
		if (!Platform.isMobile || !this.detailEl) return;
		if (total === 0) {
			this.detailEl.setText("анализ...");
			return;
		}
		const pct = Math.round((done / total) * 100);
		this.detailEl.setText(`${done}/${total} (${pct}%)`);
	}

	setState(state: MobileSyncProgressState, detail?: string): void {
		if (!Platform.isMobile || !this.rootEl || !this.iconEl || !this.statusEl || !this.detailEl) return;
		this.cancelHide();
		this.iconEl.removeClass("obsyadisk-spin");

		switch (state) {
			case "syncing":
				setIcon(this.iconEl, "refresh-cw");
				this.iconEl.addClass("obsyadisk-spin");
				this.statusEl.setText("Синхронизация");
				this.detailEl.setText(detail ?? "подготовка...");
				this.stopButtonEl?.removeAttribute("disabled");
				break;
			case "stopping":
				setIcon(this.iconEl, "octagon-x");
				this.statusEl.setText("Остановка...");
				this.detailEl.setText(detail ?? "завершаем текущую операцию");
				this.stopButtonEl?.setAttribute("disabled", "disabled");
				break;
			case "stopped":
				setIcon(this.iconEl, "octagon-x");
				this.statusEl.setText("Остановлено");
				this.detailEl.setText(detail ?? "синхронизация прервана");
				this.stopButtonEl?.removeAttribute("disabled");
				this.scheduleHide(3000);
				break;
			case "error":
				setIcon(this.iconEl, "alert-circle");
				this.statusEl.setText("Ошибка");
				this.detailEl.setText(detail ?? "синхронизация не завершена");
				this.stopButtonEl?.removeAttribute("disabled");
				this.scheduleHide(6000);
				break;
			case "done":
				setIcon(this.iconEl, "check-circle-2");
				this.statusEl.setText("Готово");
				this.detailEl.setText(detail ?? "синхронизация завершена");
				this.stopButtonEl?.removeAttribute("disabled");
				this.scheduleHide(3000);
				break;
		}
	}

	destroy(): void {
		this.cancelHide();
		this.rootEl?.remove();
		this.rootEl = null;
		this.iconEl = null;
		this.statusEl = null;
		this.detailEl = null;
		this.stopButtonEl = null;
	}

	private create(): void {
		if (this.rootEl) return;

		this.rootEl = document.body.createDiv({ cls: "obsyadisk-mobile-progress" });
		this.rootEl.setAttribute("role", "status");
		this.rootEl.setAttribute("aria-live", "polite");

		this.iconEl = this.rootEl.createDiv({ cls: "obsyadisk-mobile-progress-icon" });
		const textEl = this.rootEl.createDiv({ cls: "obsyadisk-mobile-progress-text" });
		this.statusEl = textEl.createDiv({ cls: "obsyadisk-mobile-progress-status" });
		this.detailEl = textEl.createDiv({ cls: "obsyadisk-mobile-progress-detail" });

		this.stopButtonEl = this.rootEl.createEl("button", {
			cls: "obsyadisk-mobile-progress-stop",
		});
		this.stopButtonEl.setAttribute("aria-label", "Остановить синхронизацию");
		this.stopButtonEl.onclick = () => this.onStop();
		setIcon(this.stopButtonEl, "octagon-x");
	}

	private scheduleHide(delayMs: number): void {
		this.cancelHide();
		this.hideTimer = setTimeout(() => {
			this.hideTimer = null;
			this.rootEl?.remove();
			this.rootEl = null;
			this.iconEl = null;
			this.statusEl = null;
			this.detailEl = null;
			this.stopButtonEl = null;
		}, delayMs);
	}

	private cancelHide(): void {
		if (!this.hideTimer) return;
		clearTimeout(this.hideTimer);
		this.hideTimer = null;
	}
}
