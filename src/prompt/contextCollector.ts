import * as vscode from "vscode";
import { getConfig } from "../settings/configuration";
import { ContextInfo } from "./templates";

/**
 * Collects context information for prompt building
 */
export class ContextCollector {
    collect(
        document: vscode.TextDocument,
        position: vscode.Position,
    ): ContextInfo {
        // Only collect nearby lines for speed (15 before, 5 after)
        const startLine = Math.max(0, position.line - 15);
        const endLine = Math.min(document.lineCount - 1, position.line + 5);
        const codeWindow = document.getText(
            new vscode.Range(startLine, 0, endLine, 0),
        );

        return {
            language: document.languageId,
            fileName: document.fileName,
            prefix: codeWindow,
            suffix: "",
            codeWindow,
            editHistory: "",
            fileContent: codeWindow, // Don't send entire file
        };
    }
}
