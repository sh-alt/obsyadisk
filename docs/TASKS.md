# Задачи ObsYaDisk

**Русский · [English](#tasks)**

GitHub Issues для этого проекта сейчас пуст, поэтому файл является локальным трекером задач и единственным источником до выбора внешней системы. Если в будущем задачи переносятся в GitHub Issues, этот файл следует устаревить или синхронизировать с ними.

## Как вести задачи

- Новые задаче присваивайте следующий номер вида `TASK-NNN`.
- Не удаляйте закрытые задачи — переносите их в раздел «Завершённые».
- Статусы: `Open`, `In progress`, `Blocked`, `Done`.
- Одинаково обновляйте русский и английский блоки.
- Завершение задачи сопровождайте ссылкой на коммит или release.

## Открытые задачи

### TASK-001 — Визуализация прогресса синхронизации на мобильном устройстве

- **Статус:** In progress
- **Приоритет:** Medium
- **Создано:** 2026-11-08
- **Начата:** 2026-11-09
- **Область:** mobile / UI

#### Проблема

На мобильной версии Obsidian текущий индикатор статуса и текст `done/total` в статусной строке трудно увидеть или быстро пропускают. Во время длинной синхронизации пользователь не всегда понимает, идёт ли процесс, какая часть завершена и можно ли остановить операцию без открытия настроек.

#### Цель

Добавить на мобильных устройствах явный, постоянно видимый индикатор прогресса синхронизации вместе с доступным действием остановки. Не ухудшать существующее поведение desktop-интерфейса.

#### Требования

1. Во время синхронизации на mobile пользователь видит состояние `syncing`, текущий прогресс или количество обработанных файлов.
2. Пользователь может остановить длительную синхронизацию из того же видимого элемента или сразу рядом с ним.
3. Предусмотрены состояния `stopping`, `stopped`, `error` и краткий показ `done`.
4. Состояние возвращается к исходному после завершения или автоматически скрывается через разумную паузу.
5. Индикатор не блокирует работу интерфейса и не мешает наблюдению за текущей заметкой.

#### Критерии приёмки

- На реальном мобильном устройстве во время обычной синхронизации виден понятный прогресс.
- Действие «Остановить синхронизацию» работает с mobile-индикатора.
- При ошибке пользователь получает заметное сообщение и отличимое состояние, а не просто возврат в idle.
- После восстановления у устройства прогресс не остаётся зависшим.
- Desktop-версия сохраняет работающие ribbon-меню, статусную строку и команды остановки.
- Сценарий проверен на выбранном мобильном устройстве по чек-листу из `docs/development.md#mobile`.

#### Замечания по реализации

Obsidian на mobile не даёт тех же возможностей постоянной статусной строки, что desktop. Подходящие варианты нужно сравнить перед реализацией: постоянный `Notice`, компактный floating indicator или мобильная панель/модальное состояние без блокировки редактирования.

**Текущее состояние:** реализация добавлена в `src/mobile-sync-progress.ts`, интегрирована с `runSync()` и кнопкой остановки. Production-сборка проходит. Задача остаётся `In progress`, потому что требуется ручная проверка на реальном мобильном устройстве.

### TASK-002 — Публикация текущей версии через BRAT

- **Статус:** In progress
- **Приоритет:** High
- **Создано:** 2026-11-08
- **Начата:** 2026-12-31
- **Область:** release / distribution

#### Проблема

README и документация описывают текущие изменения в `master`, включая обозреватель папок и обновлённое ribbon-меню. Однако BRAT устанавливает GitHub Release, а последний опубликованный релиз — **1.2.1**. Пользователи BRAT сейчас получают старую версию без этих изменений.

#### Цель

Опубликовать следующую версию так, чтобы пользователи могли установить её через BRAT, и синхронизировать README с реально доступной версией.

#### Требования

1. Завершить и проверить текущие изменения в рабочем дереве.
2. Запустить `npm run build` после проверки.
3. Синхронно обновить версию в `package.json` и `manifest.json`.
4. Обновить `CHANGELOG.md` и при необходимости пометить версию как предварительную.
5. Создать GitHub Release или Pre-release с файлами `main.js`, `manifest.json` и `styles.css`.
6. Убедиться, что BRAT выбирает новую версию для команды **Add a beta plugin for testing**.
7. Обновить в README указание актуальной версии и список доступных через BRAT возможностей.

#### Критерии приёмки

- Установка по `https://github.com/sh-alt/obsyadisk` через BRAT возвращает новую версию.
- Assets релиза содержат рабочий `main.js`, актуальный `manifest.json` и нужный `styles.css`.
- Версии в релизе, `package.json` и `manifest.json` совпадают.
- README не описывает как уже доступные функции, которых нет в установленной BRAT-версии.
- Если версия не готова к стабильному релизу, она опубликована как Pre-release, а README это честно отражает.

**Текущее состояние:** версия `1.3.0-beta.1` опубликована как GitHub Pre-release; `package.json`, `manifest.json`, CHANGELOG и README синхронизированы, а checksums release assets совпадают с локальными файлами. Остаётся проверить фактическую установку через BRAT на реальном устройстве.

### TASK-003 — IDE-подобное слияние конфликтов синхронизации

- **Статус:** In progress
- **Приоритет:** High
- **Создано:** 2026-12-31
- **Начата:** 2026-12-31
- **Область:** sync / conflicts

#### Проблема

Конфликт раньше разрешался только перезаписью одной целой версии другой. Общая базовая версия не сохранялась, поэтому автоматическое слияние непересекающихся правок было невозможно. Закрытие окна или ошибка операции могли продвинуть состояние и скрыть конфликт в следующем цикле.

#### Цель

Сохранять общую базовую версию, автоматически объединять безопасные текстовые изменения и для остальных блоков давать пользователю выбор текущей версии, входящей версии или обеих версий в любом порядке. Неразрешённый или неудачно записанный merge не должен считаться завершённым.

#### Критерии приёмки

- Непересекающиеся правки сливаются автоматически; одинаковые правки не дублируются.
- Для конфликтного блока доступны текущее, входящее, оба сначала текущее и оба сначала входящее.
- Файл без общей базы не объединяется автоматически, но может быть разрешён вручную.
- Delete/modify-конфликт не удаляет изменённую версию без выбора пользователя.
- Изменение любой стороны после открытия окна отменяет применение устаревшего решения.
- Закрытие окна без полного разрешения сохраняет конфликт для следующего цикла.
- `npm test` и `npm run build` проходят.
- Сценарии вручную проверены в Obsidian на desktop и mobile.

**Текущее состояние:** реализация, unit- и integration-тесты, стили и документация добавлены; `npm test` и `npm run build` проходят. Требуется ручная проверка в реальном Obsidian окружении, особенно на mobile.

---

## Завершённые задачи

Пока нет.

---

# Tasks

**[Русский](#задачи-obsyadisk) · English**

GitHub Issues are currently empty for this project, so this file is the local task tracker and single source of truth until an external tracker is selected. If tasks are later moved to GitHub Issues, retire or keep this file synchronized with them.

## Task management rules

- Assign the next identifier in the form `TASK-NNN`.
- Do not delete completed tasks; move them to the completed section.
- Statuses: `Open`, `In progress`, `Blocked`, `Done`.
- Update the Russian and English sections consistently.
- Include a commit or release link when closing a task.

## Open tasks

### TASK-001 — Mobile synchronization progress visualization

- **Status:** In progress
- **Priority:** Medium
- **Created:** 2026-11-08
- **Started:** 2026-11-09
- **Area:** mobile / UI

#### Problem

In Obsidian mobile, the current status bar and textual `done/total` progress are easy to miss. During a long sync, users may not know whether it is still running, how much work remains, or how to stop it without opening settings.

#### Goal

Add an explicit, continuously visible synchronization progress indicator on mobile devices, with an accessible stop action. Do not regress the existing desktop UI.

#### Requirements

1. During synchronization on mobile, the user sees the `syncing` state plus progress or the number of processed files.
2. The user can stop a long sync from the same visible element or immediately next to it.
3. The indicator supports `stopping`, `stopped`, `error`, and a brief `done` state.
4. It returns to the idle state after completion or disappears after a reasonable pause.
5. The indicator does not block the UI or interfere with the currently open note.

#### Acceptance criteria

- A real mobile device displays understandable progress during a normal sync.
- “Stop synchronization” works from the mobile indicator.
- Errors produce a noticeable notice and a distinguishable state instead of silently returning to idle.
- Progress does not remain stuck after restoring the app.
- Desktop ribbon, status bar, and stop commands continue to work.
- The selected mobile device is checked using the checklist in `docs/development.en.md#mobile`.

#### Implementation notes

Obsidian mobile does not provide the same persistent status-bar affordances as desktop. Compare suitable approaches before implementing: a persistent `Notice`, a compact floating indicator, or a non-blocking mobile panel/modal state.

**Current state:** the implementation was added in `src/mobile-sync-progress.ts` and integrated with `runSync()` and the stop action. The production build passes. The task remains `In progress` because it still needs verification on a real mobile device.

### TASK-002 — Publish the current version through BRAT

- **Status:** In progress
- **Priority:** High
- **Created:** 2026-11-08
- **Started:** 2026-12-31
- **Area:** release / distribution

#### Problem

The README and documentation describe the current changes in `master`, including the folder picker and updated ribbon menu. However, BRAT installs a GitHub Release, and the latest published release is **1.2.1**. BRAT users currently receive the older version without these changes.

#### Goal

Publish the next version so users can install it through BRAT and keep the README synchronized with the version that is actually available.

#### Requirements

1. Finish and verify the current working-tree changes.
2. Run `npm run build` after verification.
3. Update the version in `package.json` and `manifest.json` consistently.
4. Update `CHANGELOG.md` and mark the version as prerelease if necessary.
5. Create a GitHub Release or Pre-release containing `main.js`, `manifest.json`, and `styles.css`.
6. Verify that BRAT selects the new version for **Add a beta plugin for testing**.
7. Update the README with the current version and the features available through BRAT.

#### Acceptance criteria

- Installing `https://github.com/sh-alt/obsyadisk` through BRAT returns the new version.
- Release assets contain a working `main.js`, the current `manifest.json`, and the required `styles.css`.
- Versions in the release, `package.json`, and `manifest.json` match.
- The README does not present unreleased features as already available in the BRAT-installed version.
- If the version is not ready for a stable release, it is published as a Pre-release and the README states this clearly.

**Current state:** version `1.3.0-beta.1` was published as a GitHub Pre-release; `package.json`, `manifest.json`, the changelog, and README are synchronized, and release asset checksums match the local files. The remaining step is verifying the actual BRAT installation on a real device.

### TASK-003 — IDE-style synchronization conflict merging

- **Status:** In progress
- **Priority:** High
- **Created:** 2026-12-31
- **Started:** 2026-12-31
- **Area:** sync / conflicts

#### Problem

Conflicts previously required overwriting one complete version with the other. No common base version was persisted, so non-overlapping edits could not be merged automatically. Closing the dialog or an operation error could advance state and hide the conflict in the next cycle.

#### Goal

Persist the common base version, automatically merge safe text edits, and let users choose current, incoming, or both versions in either order for remaining blocks. An unresolved or unsuccessfully written merge must not count as complete.

#### Acceptance criteria

- Non-overlapping edits merge automatically; identical edits are not duplicated.
- Each conflict block offers current, incoming, both current-first, and both incoming-first.
- A file without a common base is not merged automatically but can be resolved manually.
- A delete/modify conflict never deletes the modified version without an explicit user choice.
- A change on either side after the dialog opens prevents application of the stale resolution.
- Closing the dialog without complete resolution preserves the conflict for the next cycle.
- `npm test` and `npm run build` pass.
- The scenarios are manually verified in Obsidian on desktop and mobile.

**Current state:** implementation, unit and integration tests, styles, and documentation were added; `npm test` and `npm run build` pass. Manual verification in a real Obsidian environment is still required, especially on mobile.

---

## Completed tasks

None yet.
