import * as vscode from 'vscode';
import { MediaPanel } from './MediaPanel';
import { SidebarProvider } from './SidebarProvider';
import { ProxyServer } from './ProxyServer';

let proxyServer: ProxyServer;

export async function activate(context: vscode.ExtensionContext) {
    // Start Proxy Server
    proxyServer = new ProxyServer();
    const port = await proxyServer.start();
    console.log(`Compile Time Proxy started on port ${port}`);

    // Register Sidebar Provider
    const sidebarProvider = new SidebarProvider(context.extensionUri);
    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(
            "compile-time.sidebarView",
            sidebarProvider
        )
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('compile-time.open', () => {
            MediaPanel.createOrShow(context.extensionUri, context, port);
        })
    );
}

export function deactivate() {
    if (proxyServer) {
        proxyServer.stop();
    }
}
