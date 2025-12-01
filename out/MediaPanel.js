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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MediaPanel = void 0;
const vscode = __importStar(require("vscode"));
const rss_parser_1 = __importDefault(require("rss-parser"));
class MediaPanel {
    constructor(panel, extensionUri, globalState, proxyPort) {
        this._disposables = [];
        this._panel = panel;
        this._extensionUri = extensionUri;
        this._globalState = globalState;
        this._proxyPort = proxyPort;
        this._parser = new rss_parser_1.default();
        this._update();
        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
        this._panel.webview.onDidReceiveMessage(async (message) => {
            switch (message.command) {
                case 'openExternal':
                    vscode.env.openExternal(vscode.Uri.parse(message.url));
                    return;
                case 'fetchRss':
                    this._fetchRss(message.url, message.index);
                    return;
                case 'getFeeds':
                    this._panel.webview.postMessage({ command: 'feedsList', data: this._globalState.get('rssFeeds', []) });
                    return;
                case 'saveFeeds':
                    await this._globalState.update('rssFeeds', message.data);
                    return;
                case 'openSimpleBrowser':
                    vscode.commands.executeCommand('simpleBrowser.show', message.url);
                    return;
                case 'log':
                    // Forward webview console logs to extension console
                    const prefix = '[WEBVIEW]';
                    if (message.level === 'error') {
                        console.error(prefix, message.message);
                    }
                    else if (message.level === 'warn') {
                        console.warn(prefix, message.message);
                    }
                    else {
                        console.log(prefix, message.message);
                    }
                    return;
            }
        }, null, this._disposables);
    }
    static createOrShow(extensionUri, context, proxyPort) {
        const column = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : undefined;
        if (MediaPanel.currentPanel) {
            MediaPanel.currentPanel._panel.reveal(column);
            return;
        }
        const panel = vscode.window.createWebviewPanel('compileTime', 'Compile Time', column || vscode.ViewColumn.One, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')]
        });
        MediaPanel.currentPanel = new MediaPanel(panel, extensionUri, context.globalState, proxyPort);
    }
    dispose() {
        MediaPanel.currentPanel = undefined;
        this._panel.dispose();
        while (this._disposables.length) {
            const x = this._disposables.pop();
            if (x) {
                x.dispose();
            }
        }
    }
    async _fetchRss(url, index) {
        try {
            const feed = await this._parser.parseURL(url);
            this._panel.webview.postMessage({ command: 'rssResult', data: feed, index: index });
        }
        catch (err) {
            this._panel.webview.postMessage({ command: 'rssError', error: err.message, index: index });
        }
    }
    _update() {
        this._panel.webview.html = this._getHtmlForWebview();
    }
    _getHtmlForWebview() {
        const scriptUri = this._panel.webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'main.js'));
        const styleUri = this._panel.webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'styles.css'));
        const hlsUri = this._panel.webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'hls.min.js'));
        // Use the proxy for the stream
        const originalStreamUrl = 'https://liveprodusphoenixeast.akamaized.net/USPhx-HD/Channel-TX-USPhx-AWS-virginia-1/Source-USPhx-16k-1-s6lk2-BP-07-02-81ykIWnsMsg_live.m3u8';
        const bloombergUri = `http://127.0.0.1:${this._proxyPort}/proxy?url=${encodeURIComponent(originalStreamUrl)}`;
        return `<!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${this._panel.webview.cspSource}; script-src ${this._panel.webview.cspSource} 'unsafe-inline'; connect-src https://hacker-news.firebaseio.com http://127.0.0.1:* https://*.bloomberg.com https://*.akamaized.net https://*.fastly.net https://*.netplus.ch ${this._panel.webview.cspSource}; img-src ${this._panel.webview.cspSource} https:; media-src https: http: blob: ${this._panel.webview.cspSource}; frame-src https://www.youtube.com;">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <link href="${styleUri}" rel="stylesheet">
            <script src="${hlsUri}"></script>
            <script>const BLOOMBERG_URI = "${bloombergUri}";</script>
            <title>Compile Time</title>
        </head>
        <body>
            <div class="tabs">
                <div class="tab active" data-target="rss">Reader</div>
                <div class="tab" data-target="tv">Bloomberg TV</div>
                <div class="tab" data-target="games">Games</div>
            </div>

            <div id="rss" class="content active">
                <div class="rss-controls">
                    <input type="text" id="search-input" placeholder="Search articles..." style="flex: 1;" />
                    <button id="show-favorites-btn">Favorites</button>
                    <button id="show-unread-btn">Unread</button>
                    <button id="rss-refresh-btn">Refresh</button>
                </div>

                <!-- Add Feed Input (hidden by default) -->
                <div id="add-feed-container" class="rss-controls" style="display: none;">
                    <input type="text" id="rss-input" placeholder="Add RSS Feed URL" style="flex: 1;" />
                    <button id="rss-submit-btn">Submit</button>
                    <button id="rss-cancel-btn">Cancel</button>
                </div>

                <!-- Filter Chips -->
                <div id="rss-filters" class="rss-filters">
                    <div class="filter-chip active" data-filter="all">All</div>
                    <!-- Dynamic filters injected here -->
                    <button class="filter-chip add-feed-chip" id="rss-add-btn">+ Add Feed</button>
                </div>

                <div id="rss-list"></div>
            </div>

            <div id="tv" class="content">
                <div class="tv-container">
                    <video id="video-player" controls playsinline crossorigin="anonymous">
                        <track kind="captions" label="English" default>
                    </video>
                    <div style="padding: 8px; color: #888; font-size: 12px; text-align: center;">
                        Audio transcoded server-side (HE-AAC → AAC-LC) using FFmpeg
                    </div>
                </div>
                <div class="tv-controls">
                    <button id="open-tv-btn">Open in External Browser</button>
                </div>
            </div>

            <div id="games" class="content">
                <div style="padding: 20px;">
                    <h2 style="margin-top: 0;">Compile Time Games</h2>
                    <p style="opacity: 0.7; margin-bottom: 20px;">Kill some time while waiting for your code to build!</p>

                    <div class="game-selector">
                        <button class="game-btn active" data-game="snake">Snake</button>
                        <button class="game-btn" data-game="2048">2048</button>
                        <button class="game-btn" data-game="minesweeper">Minesweeper</button>
                    </div>

                    <div id="game-snake" class="game-container active">
                        <div style="text-align: center; margin-bottom: 10px;">
                            <div style="margin-bottom: 10px;">
                                Score: <span id="snake-score">0</span> | High Score: <span id="snake-high-score">0</span>
                            </div>
                            <canvas id="snake-canvas" width="400" height="400" style="border: 2px solid var(--vscode-panel-border); background: #000;"></canvas>
                            <div style="margin-top: 10px; opacity: 0.7;">
                                Use Arrow Keys or WASD to move
                            </div>
                            <button id="snake-restart" style="margin-top: 10px;">Restart Game</button>
                        </div>
                    </div>

                    <div id="game-2048" class="game-container">
                        <div style="text-align: center;">
                            <div style="margin-bottom: 10px;">
                                Score: <span id="2048-score">0</span> | Best: <span id="2048-best">0</span>
                            </div>
                            <div id="2048-grid" style="display: inline-block; background: #bbada0; padding: 10px; border-radius: 6px;"></div>
                            <div style="margin-top: 10px; opacity: 0.7;">
                                Use Arrow Keys to move tiles. Combine tiles to reach 2048!
                            </div>
                            <button id="2048-restart" style="margin-top: 10px;">New Game</button>
                        </div>
                    </div>

                    <div id="game-minesweeper" class="game-container">
                        <div style="text-align: center;">
                            <div style="margin-bottom: 10px; display: flex; justify-content: center; gap: 20px;">
                                <span>Mines: <span id="mines-count">10</span></span>
                                <span>Time: <span id="mines-timer">0</span>s</span>
                            </div>
                            <div id="mines-grid" style="display: inline-block; background: #bdbdbd; padding: 10px; border: 2px solid #7b7b7b;"></div>
                            <div style="margin-top: 10px; opacity: 0.7;">
                                Left click to reveal, Right click to flag.
                            </div>
                            <div style="margin-top: 10px;">
                                <select id="mines-difficulty" style="padding: 4px; margin-right: 10px; background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); border: 1px solid var(--vscode-dropdown-border);">
                                    <option value="easy">Easy (9x9, 10 mines)</option>
                                    <option value="medium">Medium (16x16, 40 mines)</option>
                                    <option value="hard">Hard (30x16, 99 mines)</option>
                                </select>
                                <button id="mines-restart">New Game</button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <script src="${scriptUri}"></script>
        </body>
        </html>`;
    }
}
exports.MediaPanel = MediaPanel;
//# sourceMappingURL=MediaPanel.js.map