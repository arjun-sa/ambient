import * as vscode from 'vscode';

export class SidebarProvider implements vscode.WebviewViewProvider {
    _view?: vscode.WebviewView;

    constructor(private readonly _extensionUri: vscode.Uri) { }

    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken,
    ) {
        this._view = webviewView;

        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._extensionUri],
        };

        webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

        webviewView.webview.onDidReceiveMessage(data => {
            switch (data.type) {
                case 'openMediaCenter': {
                    vscode.commands.executeCommand('compile-time.open');
                    break;
                }
            }
        });
    }

    private _getHtmlForWebview(webview: vscode.Webview) {
        return `<!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Compile Time</title>
                <style>
                    body { 
                        display: flex; 
                        justify-content: center; 
                        align-items: flex-start; 
                        padding-top: 20px;
                        height: 100vh; 
                        padding: 0; 
                        margin: 0; 
                        background-color: var(--vscode-sideBar-background);
                        color: var(--vscode-sideBar-foreground);
                    }
                    button { 
                        background: var(--vscode-button-background); 
                        color: var(--vscode-button-foreground); 
                        border: none; 
                        padding: 10px 20px; 
                        cursor: pointer; 
                        width: 80%;
                        margin-top: 20px;
                    }
                    button:hover { background: var(--vscode-button-hoverBackground); }
                </style>
            </head>
            <body>
                <button onclick="openMediaCenter()">Open Media Center</button>
                <script>
                    const vscode = acquireVsCodeApi();
                    function openMediaCenter() {
                        vscode.postMessage({ type: 'openMediaCenter' });
                    }
                </script>
            </body>
            </html>`;
    }
}
