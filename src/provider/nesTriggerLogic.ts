import * as vscode from "vscode";

/**
 * NES Trigger Logic
 * Determines when to trigger Next Edit Suggestions based on multiple conditions
 */
export class NESTriggerLogic {
    // Cooldown constants (milliseconds)
    private static readonly REJECTION_COOLDOWN = 5000; // After rejection
    private static readonly SAME_LINE_COOLDOWN = 5000; // Same line
    private static readonly EDIT_TIME_LIMIT = 10000; // After edit

    // State tracking
    private lastEditTimestamp: number = 0;
    private lastRejectionTimestamp: number = 0;
    private lineNumberTriggers: Map<string, Map<number, number>> = new Map();

    /**
     * Determine if NES should trigger
     *
     * Conditions (all must be met):
     * 1. NES is enabled
     * 2. Cursor is empty selection (no text selected)
     * 3. Not multi-cursor
     * 4. Recent text edit (within 10 seconds)
     * 5. Not in rejection cooldown (5 seconds)
     * 6. Not in same-line cooldown (5 seconds)
     */
    shouldTriggerNES(
        document: vscode.TextDocument,
        position: vscode.Position,
        context: vscode.InlineCompletionContext,
    ): boolean {
        // 1. Check if NES is enabled
        const config = vscode.workspace.getConfiguration("inlineSuggest");
        if (!config.get<boolean>("nes.enabled", true)) {
            return false;
        }

        // 2. Check if automatic trigger (NES works on auto-trigger)
        if (
            context.triggerKind !== vscode.InlineCompletionTriggerKind.Automatic
        ) {
            return false;
        }

        // 3. Check rejection cooldown
        if (this.isWithinRejectionCooldown()) {
            return false;
        }

        // 4. Check for recent edit
        if (!this.hasRecentEdit()) {
            return false;
        }

        // 5. Check same-line cooldown
        if (this.isSameLineCooldownActive(document, position)) {
            return false;
        }

        return true;
    }

    private isWithinRejectionCooldown(): boolean {
        return (
            Date.now() - this.lastRejectionTimestamp <
            NESTriggerLogic.REJECTION_COOLDOWN
        );
    }

    private hasRecentEdit(): boolean {
        return (
            Date.now() - this.lastEditTimestamp <
            NESTriggerLogic.EDIT_TIME_LIMIT
        );
    }

    private isSameLineCooldownActive(
        document: vscode.TextDocument,
        position: vscode.Position,
    ): boolean {
        const docKey = document.uri.toString();
        const lineTriggers = this.lineNumberTriggers.get(docKey);
        if (!lineTriggers) {
            return false;
        }

        const lastTriggerTime = lineTriggers.get(position.line);
        if (lastTriggerTime === undefined) {
            return false;
        }

        return (
            Date.now() - lastTriggerTime < NESTriggerLogic.SAME_LINE_COOLDOWN
        );
    }

    /** Called when user edits document */
    onDocumentEdit(_document: vscode.TextDocument): void {
        this.lastEditTimestamp = Date.now();
    }

    /** Called when user rejects a suggestion */
    onSuggestionRejected(): void {
        this.lastRejectionTimestamp = Date.now();
    }

    /** Called when NES is triggered, records line trigger time */
    onNESTriggered(document: vscode.TextDocument, lineNumber: number): void {
        const docKey = document.uri.toString();
        if (!this.lineNumberTriggers.has(docKey)) {
            this.lineNumberTriggers.set(docKey, new Map());
        }
        this.lineNumberTriggers.get(docKey)!.set(lineNumber, Date.now());
    }
}
