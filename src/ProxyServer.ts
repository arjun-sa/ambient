import * as http from 'http';
import * as https from 'https';
import * as url from 'url';
import * as stream from 'stream';
import * as child_process from 'child_process';
import ffmpeg from 'fluent-ffmpeg';

export class ProxyServer {
    private _server: http.Server;
    private _port: number = 0;
    private _agent: https.Agent;
    private _ffmpegAvailable: boolean = false;

    constructor() {
        // Check if FFmpeg is available
        this._checkFFmpeg();

        this._agent = new https.Agent({
            keepAlive: true,
            maxSockets: 10,  // Reduced from 50 - more conservative for local proxy
            maxFreeSockets: 5,  // Limit idle sockets
            keepAliveMsecs: 3000,  // Increased from 1000ms
            timeout: 30000  // Overall socket timeout
        });

        this._server = http.createServer((req, res) => {
            const parsedUrl = url.parse(req.url || '', true);

            // Handle CORS preflight
            if (req.method === 'OPTIONS') {
                res.writeHead(200, {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
                    'Access-Control-Allow-Headers': 'Content-Type',
                });
                res.end();
                return;
            }

            if (parsedUrl.pathname === '/proxy') {
                const targetUrl = parsedUrl.query.url as string;
                if (!targetUrl) {
                    res.writeHead(400);
                    res.end('Missing url parameter');
                    return;
                }

                this._proxyRequest(targetUrl, res);
            } else {
                res.writeHead(404);
                res.end('Not found');
            }
        });
    }

    public async start(): Promise<number> {
        return new Promise((resolve, reject) => {
            this._server.listen(0, '127.0.0.1', () => {
                const address = this._server.address();
                if (address && typeof address !== 'string') {
                    this._port = address.port;
                    console.log(`Proxy server started on port ${this._port}`);
                    resolve(this._port);
                } else {
                    reject(new Error('Failed to get server address'));
                }
            });
        });
    }

    public stop() {
        this._server.close();
    }

    public get port(): number {
        return this._port;
    }

    private _checkFFmpeg() {
        try {
            child_process.execSync('ffmpeg -version', { stdio: 'ignore' });
            this._ffmpegAvailable = true;
            console.log('[PROXY] FFmpeg is available - HE-AAC → AAC-LC audio transcoding enabled');
            console.log(`[PROXY] _ffmpegAvailable = ${this._ffmpegAvailable}`);
        } catch (err) {
            this._ffmpegAvailable = false;
            console.warn('[PROXY] FFmpeg not found - video will not play (audio codec incompatible)');
            console.warn('[PROXY] Install FFmpeg to enable audio transcoding: brew install ffmpeg');
            console.log(`[PROXY] _ffmpegAvailable = ${this._ffmpegAvailable}`);
        }
    }

    private _proxyRequest(targetUrl: string, clientRes: http.ServerResponse) {
        const parsedTarget = url.parse(targetUrl);
        const isPlaylist = targetUrl.includes('.m3u8');

        // Only log playlists and errors, not every segment
        if (isPlaylist) {
            console.log(`[PROXY] Playlist request: ${targetUrl}`);
        }

        const options = {
            hostname: parsedTarget.hostname,
            port: parsedTarget.port || 443,
            path: parsedTarget.path,
            method: 'GET',
            agent: this._agent,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.114 Safari/537.36',
                'Accept': '*/*',
                'Accept-Encoding': 'identity',
                'Connection': 'keep-alive'
            },
            timeout: 30000
        };

        const req = https.request(options, (res) => {
            if (isPlaylist) {
                console.log(`[PROXY] Response: ${res.statusCode} for playlist`);
            }

            // Check if response is successful
            if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
                console.error(`[PROXY] Bad status ${res.statusCode} for ${targetUrl}`);
                clientRes.writeHead(res.statusCode, {
                    'Access-Control-Allow-Origin': '*',
                    'Content-Type': 'text/plain'
                });
                clientRes.end(`Upstream error: ${res.statusCode}`);
                return;
            }

            const contentType = res.headers['content-type'] || '';

            // Build response headers
            const responseHeaders: http.OutgoingHttpHeaders = {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
                'Access-Control-Allow-Headers': '*',
                'Access-Control-Expose-Headers': '*',
                'Content-Type': contentType,
                'Cache-Control': res.headers['cache-control'] || 'no-cache'
            };

            // Forward streaming headers
            const headersToForward = [
                'content-length', 'etag', 'last-modified',
                'accept-ranges', 'content-range', 'date'
            ];

            headersToForward.forEach(header => {
                if (res.headers[header]) {
                    responseHeaders[header] = res.headers[header];
                }
            });

            // Handle playlists
            if (contentType.includes('mpegurl') || isPlaylist) {
                const chunks: any[] = [];

                res.on('data', (chunk: any) => {
                    chunks.push(chunk);
                });

                res.on('end', () => {
                    try {
                        const data = Buffer.concat(chunks).toString('utf8');
                        const rewritten = this._rewriteM3u8(data, targetUrl);

                        console.log(`[PROXY] Playlist rewritten, original: ${data.length}, new: ${rewritten.length} bytes`);

                        responseHeaders['Content-Length'] = Buffer.byteLength(rewritten, 'utf8').toString();
                        delete responseHeaders['content-length']; // Remove lowercase version

                        clientRes.writeHead(200, responseHeaders);
                        clientRes.end(rewritten, 'utf8');
                    } catch (err) {
                        console.error('[PROXY] Error rewriting m3u8:', err);
                        if (!clientRes.headersSent) {
                            clientRes.writeHead(500, { 'Access-Control-Allow-Origin': '*' });
                        }
                        clientRes.end('Error processing playlist');
                    }
                });

                res.on('error', (err) => {
                    console.error('[PROXY] Error reading m3u8:', err);
                    if (!clientRes.headersSent) {
                        clientRes.writeHead(500, { 'Access-Control-Allow-Origin': '*' });
                    }
                    clientRes.end('Error reading playlist');
                });
            } else {
                // Stream segments - check if it's a .ts video segment that needs transcoding
                const isVideoSegment = targetUrl.endsWith('.ts');

                if (isVideoSegment && this._ffmpegAvailable) {
                    // Use FFmpeg to transcode audio
                    console.log(`[PROXY] Transcoding segment via FFmpeg`);
                    this._transcodeSegment(res, clientRes, responseHeaders, targetUrl);
                } else {
                    if (isVideoSegment) {
                        console.warn(`[PROXY] FFmpeg not available - passing through raw segment (will have codec issues)`);
                    }
                    // Non-video segment, pipe directly
                    clientRes.writeHead(200, responseHeaders);
                    res.pipe(clientRes);

                    res.on('error', (err) => {
                        console.error('[PROXY] Segment stream error:', err);
                        if (!clientRes.destroyed) {
                            clientRes.destroy();
                        }
                    });

                    clientRes.on('error', (err) => {
                        console.error('[PROXY] Client connection error:', err);
                        if (!res.destroyed) {
                            res.destroy();
                        }
                    });
                }
            }
        });

        req.on('error', (e) => {
            console.error(`[PROXY] Request error for ${targetUrl}:`, e.message);
            if (!clientRes.headersSent) {
                clientRes.writeHead(500, {
                    'Access-Control-Allow-Origin': '*',
                    'Content-Type': 'text/plain'
                });
            }
            if (!clientRes.writableEnded) {
                clientRes.end(`Proxy error: ${e.message}`);
            }
        });

        req.on('timeout', () => {
            console.error(`[PROXY] Timeout for ${targetUrl}`);
            req.destroy();
            if (!clientRes.headersSent) {
                clientRes.writeHead(504, {
                    'Access-Control-Allow-Origin': '*',
                    'Content-Type': 'text/plain'
                });
            }
            if (!clientRes.writableEnded) {
                clientRes.end('Gateway timeout');
            }
        });

        req.end();
    }

    private _transcodeSegment(
        inputStream: http.IncomingMessage,
        clientRes: http.ServerResponse,
        responseHeaders: http.OutgoingHttpHeaders,
        segmentUrl: string
    ) {
        console.log(`[PROXY] _transcodeSegment called for: ${segmentUrl.substring(segmentUrl.length - 50)}`);

        // Remove Content-Length header since the output size will be different
        delete responseHeaders['content-length'];
        delete responseHeaders['Content-Length'];

        // Send headers before FFmpeg starts outputting
        clientRes.writeHead(200, responseHeaders);

        console.log('[PROXY] Creating FFmpeg command...');

        try {
            const command = ffmpeg(inputStream)
                .inputFormat('mpegts')
                .outputFormat('mpegts')
                .videoCodec('copy')  // Copy video stream without re-encoding (fast)
                .noAudio()           // Strip audio (VSCode webview cannot decode any AAC variant)
                .outputOptions([
                    '-map 0:v',      // Map only video stream
                    '-copyts',       // Copy timestamps
                    '-muxdelay 0',
                    '-muxpreload 0'
                ]);

            // Create a passthrough stream for FFmpeg output
            const ffmpegStream = new stream.PassThrough();

            command
                .on('start', (commandLine) => {
                    console.log(`[PROXY] FFmpeg started: ${commandLine}`);
                })
                .on('error', (err, stdout, stderr) => {
                    console.error(`[PROXY] FFmpeg error: ${err.message}`);
                    if (stderr) {
                        console.error(`[PROXY] FFmpeg stderr: ${stderr.substring(0, 500)}`);
                    }
                    if (!clientRes.destroyed) {
                        clientRes.destroy();
                    }
                })
                .on('stderr', (stderrLine) => {
                    // Log important FFmpeg stderr messages
                    if (stderrLine.includes('Error') || stderrLine.includes('Invalid') || stderrLine.includes('failed')) {
                        console.error(`[PROXY] FFmpeg: ${stderrLine}`);
                    }
                })
                .pipe(ffmpegStream, { end: true });

            // Pipe FFmpeg output to client
            ffmpegStream.pipe(clientRes);

            // Handle client disconnection
            clientRes.on('close', () => {
                command.kill('SIGKILL');
                ffmpegStream.destroy();
            });

            clientRes.on('error', (err) => {
                command.kill('SIGKILL');
                ffmpegStream.destroy();
            });

        } catch (err: any) {
            console.error(`[PROXY] Failed to start FFmpeg: ${err.message}`);
            if (!clientRes.destroyed) {
                clientRes.destroy();
            }
        }
    }

    private _rewriteM3u8(content: string, baseUrl: string): string {
        const lines = content.split('\n');
        const rewrittenLines: string[] = [];
        let skipNextLine = false;

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const trimmed = line.trim();

            // Skip audio track declarations to avoid codec issues in VSCode webview
            if (trimmed.startsWith('#EXT-X-MEDIA:') && trimmed.includes('TYPE=AUDIO')) {
                console.log('[PROXY] Skipping audio track declaration');
                continue;
            }

            // Skip audio codec in stream info
            if (trimmed.startsWith('#EXT-X-STREAM-INF:')) {
                // Remove AUDIO="..." attribute to prevent audio track loading
                const cleanedLine = line.replace(/,?AUDIO="[^"]*"/g, '');
                rewrittenLines.push(cleanedLine);
                continue;
            }

            // Keep comment lines as-is
            if (trimmed.startsWith('#') || trimmed === '') {
                rewrittenLines.push(line);
                continue;
            }

            // Rewrite URL lines
            const absoluteUrl = url.resolve(baseUrl, trimmed);
            const proxiedUrl = `http://127.0.0.1:${this._port}/proxy?url=${encodeURIComponent(absoluteUrl)}`;
            rewrittenLines.push(proxiedUrl);
        }

        return rewrittenLines.join('\n');
    }
}
