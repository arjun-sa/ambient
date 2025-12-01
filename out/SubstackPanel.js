"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.SubstackPanel = void 0;
const vscode = __importStar(require("vscode"));
const proxyServer_1 = require("./proxyServer");
class SubstackPanel {
    constructor(panel, extensionUri, proxyPort) {
        this._disposables = [];
        this._panel = panel;
        this._extensionUri = extensionUri;
        // Set the webview's initial html content
        this._update(proxyPort);
        // Listen for when the panel is disposed
        // This happens when the user closes the panel or when the panel is closed programmatically
        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
        // Handle messages from the webview
        this._panel.webview.onDidReceiveMessage(message => {
            switch (message.command) {
                case 'navigate':
                    this._navigateTo(message.url, proxyPort);
                    return;
            }
        }, null, this._disposables);
    }
    static async createOrShow(extensionUri) {
        const column = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : undefined;
        // If we already have a panel, show it.
        if (SubstackPanel.currentPanel) {
            SubstackPanel.currentPanel._panel.reveal(column);
            return;
        }
        // Start proxy if not running
        if (!SubstackPanel._proxyServer) {
            SubstackPanel._proxyServer = new proxyServer_1.ProxyServer();
            await SubstackPanel._proxyServer.start();
        }
        const proxyPort = SubstackPanel._proxyServer.port;
        // Otherwise, create a new panel.
        const panel = vscode.window.createWebviewPanel('substack', 'Substack', column || vscode.ViewColumn.One, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')]
        });
        SubstackPanel.currentPanel = new SubstackPanel(panel, extensionUri, proxyPort);
    }
    dispose() {
        SubstackPanel.currentPanel = undefined;
        // Clean up our resources
        this._panel.dispose();
        while (this._disposables.length) {
            const x = this._disposables.pop();
            if (x) {
                x.dispose();
            }
        }
        // We don't stop the proxy here because we might want to keep it alive for re-opening
        // But for now, let's keep it simple. If we wanted to be strict, we'd stop it if no panels exist.
    }
    _navigateTo(url, proxyPort) {
        // Simple logic to convert full URL to proxy URL
        // If user pastes "https://substack.com/foo", we want "http://localhost:PORT/foo"
        let targetPath = '/';
        try {
            if (url.includes('substack.com')) {
                const urlObj = new URL(url);
                targetPath = urlObj.pathname + urlObj.search;
            }
            else if (url.startsWith('/')) {
                targetPath = url;
            }
        }
        catch (e) {
            // Invalid URL, ignore or default to root
        }
        const proxyUrl = `http://localhost:${proxyPort}${targetPath}`;
        this._panel.webview.postMessage({ command: 'loadUrl', url: proxyUrl });
    }
    _update(proxyPort) {
        this._panel.webview.html = this._getHtmlForWebview(proxyPort);
    }
    _getHtmlForWebview(proxyPort) {
        return `<!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Substack</title>
            <style>
                body, html { margin: 0; padding: 0; height: 100%; overflow: hidden; display: flex; flex-direction: column; }
                #controls {
                    background: var(--vscode-editor-background);
                    border-bottom: 1px solid var(--vscode-widget-border);
                    padding: 5px 10px;
                    display: flex;
                    gap: 10px;
                    align-items: center;
                }
                #url-input {
                    flex-grow: 1;
                    background: var(--vscode-input-background);
                    color: var(--vscode-input-foreground);
                    border: 1px solid var(--vscode-input-border);
                    padding: 4px;
                }
                button {
                    background: var(--vscode-button-background);
                    color: var(--vscode-button-foreground);
                    border: none;
                    padding: 4px 12px;
                    cursor: pointer;
                }
                button:hover {
                    background: var(--vscode-button-hoverBackground);
                }
                iframe {
                    flex-grow: 1;
                    border: none;
                    width: 100%;
                    height: 100%;
                }
            </style>
        </head>
        <body>
            <div id="controls">
                <input type="text" id="url-input" placeholder="Paste Substack Magic Link or URL here..." />
                <button id="go-btn">Go</button>
                <button id="home-btn">Home</button>
            </div>
            <iframe id="content-frame" src="http://localhost:${proxyPort}/" allow="clipboard-read; clipboard-write;"></iframe>
            <script>
                const vscode = acquireVsCodeApi();
                const frame = document.getElementById('content-frame');
                const input = document.getElementById('url-input');
                const goBtn = document.getElementById('go-btn');
                const homeBtn = document.getElementById('home-btn');

                goBtn.addEventListener('click', () => {
                    const url = input.value;
                    if (url) {
                        vscode.postMessage({ command: 'navigate', url: url });
                    }
                });

                homeBtn.addEventListener('click', () => {
                    vscode.postMessage({ command: 'navigate', url: '/' });
                });

                input.addEventListener('keypress', (e) => {
                    if (e.key === 'Enter') {
                        goBtn.click();
                    }
                });

                window.addEventListener('message', event => {
                    const message = event.data;
                    switch (message.command) {
                        case 'loadUrl':
                            frame.src = message.url;
                            break;
                    }
                });
            </script>
        </body>
        </html>`;
    }
}
exports.SubstackPanel = SubstackPanel;
//# sourceMappingURL=SubstackPanel.js.map