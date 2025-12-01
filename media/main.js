const vscode = acquireVsCodeApi();

// State
let feeds = [];
let allArticles = []; // Store all fetched articles
let activeFilter = 'all';
let searchQuery = '';
let readArticles = new Set(); // Track read article URLs
let favoriteArticles = new Set(); // Track favorited article URLs

// DOM Elements
const rssInput = document.getElementById('rss-input');
const rssAddBtn = document.getElementById('rss-add-btn');
const rssSubmitBtn = document.getElementById('rss-submit-btn');
const rssCancelBtn = document.getElementById('rss-cancel-btn');
const addFeedContainer = document.getElementById('add-feed-container');
const rssRefreshBtn = document.getElementById('rss-refresh-btn');
const searchInput = document.getElementById('search-input');
const showFavoritesBtn = document.getElementById('show-favorites-btn');
const showUnreadBtn = document.getElementById('show-unread-btn');
const rssFiltersContainer = document.getElementById('rss-filters');
const rssList = document.getElementById('rss-list');
const openTvBtn = document.getElementById('open-tv-btn');
const video = document.getElementById('video-player');

// --- Initialization ---
window.addEventListener('load', () => {
    // Load saved state from vscode
    const state = vscode.getState() || {};
    readArticles = new Set(state.readArticles || []);
    favoriteArticles = new Set(state.favoriteArticles || []);

    // Request saved feeds
    vscode.postMessage({ command: 'getFeeds' });
});

// Save state to vscode
function saveState() {
    vscode.setState({
        readArticles: Array.from(readArticles),
        favoriteArticles: Array.from(favoriteArticles)
    });
}

// --- Tab Switching ---
document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.content').forEach(c => c.classList.remove('active'));

        tab.classList.add('active');
        const targetId = tab.getAttribute('data-target');
        document.getElementById(targetId).classList.add('active');

        if (targetId === 'tv') {
            initHls();
        } else {
            stopHls();
        }
    });
});

// --- RSS Logic ---

// Default Feeds
const DEFAULT_FEEDS = [
    { name: 'Hacker News', url: 'http://news.ycombinator.com/rss' },
    { name: 'TechCrunch', url: 'https://techcrunch.com/feed/' },
    { name: 'MIT AI', url: 'http://news.mit.edu/rss/topic/artificial-intelligence2' },
    { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
    { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
    { name: 'Reuters Tech', url: 'https://www.reutersagency.com/feed/?taxonomy=best-topics&post_type=best' },
    { name: 'Wired', url: 'https://www.wired.com/feed/rss' },
    { name: 'MIT News', url: 'https://news.mit.edu/rss/feed' },
    { name: 'NPR Tech', url: 'https://feeds.npr.org/1019/rss.xml' }
];

// Show add feed input
rssAddBtn.addEventListener('click', () => {
    addFeedContainer.style.display = 'flex';
    rssInput.focus();
});

// Submit new feed
rssSubmitBtn.addEventListener('click', () => {
    const url = rssInput.value.trim();
    if (url) {
        addFeed(url);
        rssInput.value = '';
        addFeedContainer.style.display = 'none';
    }
});

// Cancel adding feed
rssCancelBtn.addEventListener('click', () => {
    rssInput.value = '';
    addFeedContainer.style.display = 'none';
});

// Submit on Enter key
rssInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        const url = rssInput.value.trim();
        if (url) {
            addFeed(url);
            rssInput.value = '';
            addFeedContainer.style.display = 'none';
        }
    }
});

rssRefreshBtn.addEventListener('click', () => {
    fetchAllFeeds();
});

searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderArticles();
});

let showingFavorites = false;
showFavoritesBtn.addEventListener('click', () => {
    showingFavorites = !showingFavorites;
    showingUnread = false;
    showFavoritesBtn.style.opacity = showingFavorites ? '1' : '0.7';
    showUnreadBtn.style.opacity = '0.7';
    renderArticles();
});

let showingUnread = false;
showUnreadBtn.addEventListener('click', () => {
    showingUnread = !showingUnread;
    showingFavorites = false;
    showUnreadBtn.style.opacity = showingUnread ? '1' : '0.7';
    showFavoritesBtn.style.opacity = '0.7';
    renderArticles();
});

function addFeed(url) {
    // Simple name extraction
    let name = 'New Feed';
    try {
        const hostname = new URL(url).hostname;
        name = hostname.replace('www.', '').replace('.com', '');
        name = name.charAt(0).toUpperCase() + name.slice(1);
    } catch (e) { }

    feeds.push({ name, url });
    saveFeeds();
    renderFilters();
    fetchAllFeeds(); // Reload all
}

function removeFeed(index) {
    feeds.splice(index, 1);
    saveFeeds();
    renderFilters();
    fetchAllFeeds(); // Reload all
}

function saveFeeds() {
    vscode.postMessage({ command: 'saveFeeds', data: feeds });
}

function renderFilters() {
    // Clear existing dynamic filters (keep "All")
    const allChip = rssFiltersContainer.querySelector('[data-filter="all"]');
    rssFiltersContainer.innerHTML = '';
    rssFiltersContainer.appendChild(allChip);

    // Re-bind "All" click
    allChip.onclick = () => setFilter('all');
    if (activeFilter === 'all') allChip.classList.add('active');
    else allChip.classList.remove('active');

    feeds.forEach((feed, index) => {
        const chip = document.createElement('div');
        chip.className = 'filter-chip';
        if (activeFilter === index.toString()) chip.classList.add('active');

        const span = document.createElement('span');
        span.textContent = feed.name;
        span.onclick = () => setFilter(index.toString());

        const close = document.createElement('span');
        close.className = 'close-btn';
        close.innerHTML = '&times;';
        close.onclick = (e) => {
            e.stopPropagation();
            removeFeed(index);
        };

        chip.appendChild(span);
        chip.appendChild(close);
        rssFiltersContainer.appendChild(chip);
    });

    // Re-append the Add Feed button
    if (rssAddBtn) {
        rssFiltersContainer.appendChild(rssAddBtn);
    }
}

function setFilter(filter) {
    activeFilter = filter;
    renderFilters(); // Update active state
    renderArticles();
}

function fetchAllFeeds() {
    rssList.innerHTML = '<div class="news-item">Loading feeds...</div>';
    allArticles = []; // Reset
    let pending = feeds.length;

    if (pending === 0) {
        rssList.innerHTML = '<div class="news-item">No feeds added.</div>';
        return;
    }

    feeds.forEach((feed, index) => {
        vscode.postMessage({ command: 'fetchRss', url: feed.url, index: index });
    });
}

function processRssResult(feed, index) {
    if (feed && feed.items) {
        feed.items.forEach(item => {
            // Add metadata for filtering/display
            item._sourceName = feeds[index] ? feeds[index].name : 'Unknown';
            item._sourceIndex = index.toString();
            item._timestamp = item.pubDate ? new Date(item.pubDate).getTime() : 0;
            allArticles.push(item);
        });
    }
    renderArticles();
}

function renderArticles() {
    rssList.innerHTML = '';

    // Filter by source
    let displayArticles = allArticles;
    if (activeFilter !== 'all') {
        displayArticles = allArticles.filter(item => item._sourceIndex === activeFilter);
    }

    // Filter by search query
    if (searchQuery) {
        displayArticles = displayArticles.filter(item => {
            const searchText = `${item.title} ${item.contentSnippet || ''}`.toLowerCase();
            return searchText.includes(searchQuery);
        });
    }

    // Filter by favorites
    if (showingFavorites) {
        displayArticles = displayArticles.filter(item => favoriteArticles.has(item.link));
    }

    // Filter by unread
    if (showingUnread) {
        displayArticles = displayArticles.filter(item => !readArticles.has(item.link));
    }

    // Sort by date (newest first)
    displayArticles.sort((a, b) => b._timestamp - a._timestamp);

    if (displayArticles.length === 0) {
        rssList.innerHTML = '<div class="news-item">No articles found.</div>';
        return;
    }

    displayArticles.forEach(item => {
        const isRead = readArticles.has(item.link);
        const isFavorite = favoriteArticles.has(item.link);

        // Extract domain
        let domain = '';
        if (item.link) {
            try {
                const urlObj = new URL(item.link);
                domain = `(${urlObj.hostname.replace('www.', '')})`;
            } catch (e) { }
        }

        const div = document.createElement('div');
        div.className = `news-item ${isRead ? 'read' : 'unread'}`;
        div.innerHTML = `
            <div class="news-header">
                <span class="favorite-star ${isFavorite ? 'active' : ''}" data-url="${item.link}">★</span>
                <div class="news-title">
                    ${item.title}
                    <span class="news-domain">${domain}</span>
                </div>
            </div>
            <div class="news-meta">
                <span class="source-tag">${item._sourceName}</span> |
                ${item.pubDate ? new Date(item.pubDate).toLocaleDateString() : ''}
            </div>
            <div class="news-summary">${item.contentSnippet || ''}</div>
            <div class="news-actions">
                <button class="read-full-btn" data-url="${item.link}">Read Full Article</button>
                <button class="mark-read-btn" data-url="${item.link}">${isRead ? 'Mark Unread' : 'Mark Read'}</button>
            </div>
        `;

        // Favorite star click
        const star = div.querySelector('.favorite-star');
        star.addEventListener('click', (e) => {
            e.stopPropagation();
            if (favoriteArticles.has(item.link)) {
                favoriteArticles.delete(item.link);
            } else {
                favoriteArticles.add(item.link);
            }
            saveState();
            renderArticles();
        });

        // Mark read/unread button click
        const markReadBtn = div.querySelector('.mark-read-btn');
        markReadBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (readArticles.has(item.link)) {
                readArticles.delete(item.link);
            } else {
                readArticles.add(item.link);
            }
            saveState();
            renderArticles();
        });

        // Read full article button click
        const readFullBtn = div.querySelector('.read-full-btn');
        readFullBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (item.link) {
                readArticles.add(item.link);
                saveState();
                vscode.postMessage({ command: 'openSimpleBrowser', url: item.link });
                renderArticles();
            }
        });

        // Clicking article opens in external browser
        div.addEventListener('click', () => {
            if (item.link) {
                readArticles.add(item.link);
                saveState();
                vscode.postMessage({ command: 'openExternal', url: item.link });
                renderArticles();
            }
        });

        rssList.appendChild(div);
    });
}

// --- TV Logic ---
let hls = null;
// BLOOMBERG_URI is injected by MediaPanel

// Intercept console to send to extension
const originalLog = console.log;
const originalError = console.error;
const originalWarn = console.warn;

console.log = function (...args) {
    originalLog.apply(console, args);
    vscode.postMessage({ command: 'log', level: 'log', message: args.join(' ') });
};

console.error = function (...args) {
    originalError.apply(console, args);
    vscode.postMessage({ command: 'log', level: 'error', message: args.join(' ') });
};

console.warn = function (...args) {
    originalWarn.apply(console, args);
    vscode.postMessage({ command: 'log', level: 'warn', message: args.join(' ') });
};

function initHls() {
    // Add video element event listeners for diagnostics
    video.addEventListener('loadstart', () => console.log('[VIDEO] loadstart'));
    video.addEventListener('loadedmetadata', () => {
        console.log('[VIDEO] loadedmetadata');

        // Check for text tracks
        const textTracks = video.textTracks;
        console.log(`[VIDEO] Text tracks available: ${textTracks.length}`);
        for (let i = 0; i < textTracks.length; i++) {
            const track = textTracks[i];
            console.log(`[VIDEO] Track ${i}: ${track.kind} - ${track.label} (${track.language}) - mode: ${track.mode}`);

            // Enable captions if available
            if (track.kind === 'captions' || track.kind === 'subtitles') {
                track.mode = 'showing';
                console.log(`[VIDEO] Enabled ${track.kind} track: ${track.label}`);
            }
        }
    });
    video.addEventListener('loadeddata', () => console.log('[VIDEO] loadeddata'));
    video.addEventListener('canplay', () => console.log('[VIDEO] canplay'));
    video.addEventListener('canplaythrough', () => console.log('[VIDEO] canplaythrough'));
    video.addEventListener('playing', () => console.log('[VIDEO] playing'));
    video.addEventListener('waiting', () => console.log('[VIDEO] waiting (buffering)'));
    video.addEventListener('stalled', () => console.log('[VIDEO] stalled'));
    video.addEventListener('suspend', () => console.log('[VIDEO] suspend'));
    video.addEventListener('error', (e) => {
        console.error('[VIDEO] error:', video.error?.code, video.error?.message);
        if (video.error) {
            const errorCodes = {
                1: 'MEDIA_ERR_ABORTED',
                2: 'MEDIA_ERR_NETWORK',
                3: 'MEDIA_ERR_DECODE',
                4: 'MEDIA_ERR_SRC_NOT_SUPPORTED'
            };
            console.error('[VIDEO] Error details:', errorCodes[video.error.code] || 'UNKNOWN', video.error.message);
        }
    });

    if (Hls.isSupported()) {
        if (hls) {
            hls.destroy();
        }
        hls = new Hls({
            debug: false,
            enableWorker: true,
            lowLatencyMode: false,

            // Buffer settings
            maxBufferLength: 30,
            maxMaxBufferLength: 60,
            maxBufferSize: 60 * 1000 * 1000,
            maxBufferHole: 0.5,

            // Live stream settings
            liveSyncDurationCount: 3,
            liveMaxLatencyDurationCount: 10,
            liveDurationInfinity: true,

            // Loading/retry settings
            manifestLoadingTimeOut: 10000,
            manifestLoadingMaxRetry: 3,
            manifestLoadingRetryDelay: 1000,

            levelLoadingTimeOut: 10000,
            levelLoadingMaxRetry: 3,
            levelLoadingRetryDelay: 1000,

            fragLoadingTimeOut: 20000,
            fragLoadingMaxRetry: 4,
            fragLoadingRetryDelay: 1000,

            // Quality settings
            startLevel: -1,
            capLevelToPlayerSize: true,

            // Other
            autoStartLoad: true,
            backBufferLength: 30,
            abrEwmaDefaultEstimate: 500000
        });
        console.log('[HLS] Loading source:', BLOOMBERG_URI);
        hls.loadSource(BLOOMBERG_URI);

        console.log('[HLS] Attaching media to video element');
        hls.attachMedia(video);

        hls.on(Hls.Events.MEDIA_ATTACHED, function () {
            console.log('[HLS] Media attached successfully');
        });

        hls.on(Hls.Events.MANIFEST_PARSED, function (event, data) {
            console.log('[HLS] Manifest parsed, levels:', data.levels.length);
            data.levels.forEach((level, i) => {
                console.log(`[HLS] Level ${i}: ${level.width}x${level.height} @ ${level.bitrate}bps`);
            });

            // Check for subtitle/caption tracks
            if (data.subtitles && data.subtitles.length > 0) {
                console.log(`[HLS] Found ${data.subtitles.length} subtitle tracks`);
                data.subtitles.forEach((track, i) => {
                    console.log(`[HLS] Subtitle ${i}: ${track.name} (${track.lang})`);
                });
            } else {
                console.log('[HLS] No subtitle tracks found in stream');
            }

            console.log('[HLS] Attempting to play...');
            video.play().catch(e => console.error("[HLS] Autoplay prevented:", e));
        });

        hls.on(Hls.Events.LEVEL_LOADED, function (event, data) {
            console.log('[HLS] Level loaded, fragments:', data.details.fragments.length);
        });

        hls.on(Hls.Events.FRAG_LOADING, function (event, data) {
            console.log(`[HLS] Loading fragment #${data.frag.sn}, URL: ${data.frag.url}`);
        });

        hls.on(Hls.Events.FRAG_LOADED, function (event, data) {
            const loadTime = data.stats.loading.end - data.stats.loading.start;
            console.log(`[HLS] Loaded fragment #${data.frag.sn}, size: ${data.stats.loaded} bytes, time: ${loadTime}ms`);
        });

        hls.on(Hls.Events.FRAG_PARSING_DATA, function (event, data) {
            console.log(`[HLS] Parsing fragment #${data.frag.sn}`);
        });

        hls.on(Hls.Events.FRAG_PARSED, function (event, data) {
            console.log(`[HLS] Parsed fragment #${data.frag.sn}`);
        });

        hls.on(Hls.Events.BUFFER_APPENDED, function (event, data) {
            console.log('[HLS] Buffer appended');
        });

        hls.on(Hls.Events.ERROR, function (event, data) {
            console.error('[HLS] Error event:', {
                type: data.type,
                details: data.details,
                fatal: data.fatal,
                url: data.url,
                response: data.response,
                reason: data.reason
            });

            if (data.fatal) {
                switch (data.type) {
                    case Hls.ErrorTypes.NETWORK_ERROR:
                        console.error("[HLS] FATAL network error - attempting recovery");
                        hls.startLoad();
                        break;
                    case Hls.ErrorTypes.MEDIA_ERROR:
                        console.error("[HLS] FATAL media error - attempting recovery");
                        hls.recoverMediaError();
                        break;
                    default:
                        console.error("[HLS] FATAL unrecoverable error - destroying");
                        hls.destroy();
                        break;
                }
            }
        });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = BLOOMBERG_URI;
        video.addEventListener('loadedmetadata', function () {
            video.play();
        });
    }
}

function stopHls() {
    if (hls) {
        hls.destroy();
        hls = null;
    }
    video.pause();
    video.src = "";
}

openTvBtn.addEventListener('click', () => {
    vscode.postMessage({ command: 'openExternal', url: 'https://www.bloomberg.com/live/us' });
});

// --- Message Handling ---
window.addEventListener('message', event => {
    const message = event.data;
    switch (message.command) {
        case 'rssResult':
            // We now expect an index to identify which feed this is
            processRssResult(message.data, message.index);
            break;
        case 'rssError':
            console.error("RSS Error:", message.error);
            // Don't clear list, just log it. Other feeds might succeed.
            break;
        case 'feedsList':
            feeds = message.data;
            if (!feeds || feeds.length === 0) {
                feeds = DEFAULT_FEEDS;
                saveFeeds();
            }
            renderFilters();
            fetchAllFeeds();
            break;
    }
});

// --- GAMES ---

// Game selector
document.querySelectorAll('.game-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const game = btn.getAttribute('data-game');
        document.querySelectorAll('.game-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.game-container').forEach(g => g.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`game-${game}`).classList.add('active');
    });
});

// --- SNAKE GAME ---
const snakeCanvas = document.getElementById('snake-canvas');
const snakeCtx = snakeCanvas.getContext('2d');
const snakeScoreEl = document.getElementById('snake-score');
const snakeHighScoreEl = document.getElementById('snake-high-score');
const snakeRestartBtn = document.getElementById('snake-restart');

const SNAKE_GRID_SIZE = 20;
const SNAKE_CELL_SIZE = snakeCanvas.width / SNAKE_GRID_SIZE;

let snake = [];
let snakeDir = { x: 1, y: 0 };
let snakeFood = {};
let snakeScore = 0;
let snakeHighScore = parseInt(localStorage.getItem('snakeHighScore') || '0');
let snakeGameRunning = false;
let snakeGameLoop = null;

snakeHighScoreEl.textContent = snakeHighScore;

function initSnake() {
    snake = [{ x: 10, y: 10 }];
    snakeDir = { x: 1, y: 0 };
    snakeScore = 0;
    snakeScoreEl.textContent = snakeScore;
    spawnFood();
    snakeGameRunning = true;
    if (snakeGameLoop) clearInterval(snakeGameLoop);
    snakeGameLoop = setInterval(updateSnake, 100);
}

function spawnFood() {
    snakeFood = {
        x: Math.floor(Math.random() * SNAKE_GRID_SIZE),
        y: Math.floor(Math.random() * SNAKE_GRID_SIZE)
    };
}

function updateSnake() {
    if (!snakeGameRunning) return;

    const head = { x: snake[0].x + snakeDir.x, y: snake[0].y + snakeDir.y };

    // Check collision with walls
    if (head.x < 0 || head.x >= SNAKE_GRID_SIZE || head.y < 0 || head.y >= SNAKE_GRID_SIZE) {
        gameOver();
        return;
    }

    // Check collision with self
    if (snake.some(segment => segment.x === head.x && segment.y === head.y)) {
        gameOver();
        return;
    }

    snake.unshift(head);

    // Check if food eaten
    if (head.x === snakeFood.x && head.y === snakeFood.y) {
        snakeScore += 10;
        snakeScoreEl.textContent = snakeScore;
        if (snakeScore > snakeHighScore) {
            snakeHighScore = snakeScore;
            snakeHighScoreEl.textContent = snakeHighScore;
            localStorage.setItem('snakeHighScore', snakeHighScore);
        }
        spawnFood();
    } else {
        snake.pop();
    }

    drawSnake();
}

function drawSnake() {
    snakeCtx.fillStyle = '#000';
    snakeCtx.fillRect(0, 0, snakeCanvas.width, snakeCanvas.height);

    // Draw snake
    snakeCtx.fillStyle = '#0f0';
    snake.forEach(segment => {
        snakeCtx.fillRect(
            segment.x * SNAKE_CELL_SIZE,
            segment.y * SNAKE_CELL_SIZE,
            SNAKE_CELL_SIZE - 1,
            SNAKE_CELL_SIZE - 1
        );
    });

    // Draw food
    snakeCtx.fillStyle = '#f00';
    snakeCtx.fillRect(
        snakeFood.x * SNAKE_CELL_SIZE,
        snakeFood.y * SNAKE_CELL_SIZE,
        SNAKE_CELL_SIZE - 1,
        SNAKE_CELL_SIZE - 1
    );
}

function gameOver() {
    snakeGameRunning = false;
    clearInterval(snakeGameLoop);
    snakeCtx.fillStyle = '#fff';
    snakeCtx.font = '30px Arial';
    snakeCtx.fillText('Game Over!', snakeCanvas.width / 2 - 80, snakeCanvas.height / 2);
}

document.addEventListener('keydown', (e) => {
    if (!snakeGameRunning) return;

    const key = e.key.toLowerCase();

    if ((key === 'arrowup' || key === 'w') && snakeDir.y === 0) {
        snakeDir = { x: 0, y: -1 };
    } else if ((key === 'arrowdown' || key === 's') && snakeDir.y === 0) {
        snakeDir = { x: 0, y: 1 };
    } else if ((key === 'arrowleft' || key === 'a') && snakeDir.x === 0) {
        snakeDir = { x: -1, y: 0 };
    } else if ((key === 'arrowright' || key === 'd') && snakeDir.x === 0) {
        snakeDir = { x: 1, y: 0 };
    }
});

snakeRestartBtn.addEventListener('click', initSnake);
initSnake();

// --- 2048 GAME ---
const grid2048El = document.getElementById('2048-grid');
const score2048El = document.getElementById('2048-score');
const best2048El = document.getElementById('2048-best');
const restart2048Btn = document.getElementById('2048-restart');

const GRID_SIZE = 4;
let grid2048 = [];
let score2048 = 0;
let best2048 = parseInt(localStorage.getItem('2048Best') || '0');

best2048El.textContent = best2048;

function init2048() {
    grid2048 = Array(GRID_SIZE).fill(null).map(() => Array(GRID_SIZE).fill(0));
    score2048 = 0;
    score2048El.textContent = score2048;
    addRandomTile();
    addRandomTile();
    render2048();
}

function addRandomTile() {
    const emptyCells = [];
    for (let i = 0; i < GRID_SIZE; i++) {
        for (let j = 0; j < GRID_SIZE; j++) {
            if (grid2048[i][j] === 0) {
                emptyCells.push({ i, j });
            }
        }
    }
    if (emptyCells.length > 0) {
        const { i, j } = emptyCells[Math.floor(Math.random() * emptyCells.length)];
        grid2048[i][j] = Math.random() < 0.9 ? 2 : 4;
    }
}

function render2048() {
    grid2048El.innerHTML = '';
    for (let i = 0; i < GRID_SIZE; i++) {
        for (let j = 0; j < GRID_SIZE; j++) {
            const cell = document.createElement('div');
            cell.style.cssText = `
                width: 80px;
                height: 80px;
                background: ${grid2048[i][j] === 0 ? '#cdc1b4' : getTileColor(grid2048[i][j])};
                color: ${grid2048[i][j] > 4 ? '#f9f6f2' : '#776e65'};
                display: inline-flex;
                align-items: center;
                justify-content: center;
                margin: 5px;
                font-size: ${grid2048[i][j] >= 1000 ? '24px' : '32px'};
                font-weight: bold;
                border-radius: 3px;
                vertical-align: top;
            `;
            cell.textContent = grid2048[i][j] === 0 ? '' : grid2048[i][j];
            grid2048El.appendChild(cell);
        }
        grid2048El.appendChild(document.createElement('br'));
    }
}

function getTileColor(value) {
    const colors = {
        2: '#eee4da',
        4: '#ede0c8',
        8: '#f2b179',
        16: '#f59563',
        32: '#f67c5f',
        64: '#f65e3b',
        128: '#edcf72',
        256: '#edcc61',
        512: '#edc850',
        1024: '#edc53f',
        2048: '#edc22e'
    };
    return colors[value] || '#3c3a32';
}

restart2048Btn.addEventListener('click', init2048);
init2048();

// --- MINESWEEPER ---
const minesGridEl = document.getElementById('mines-grid');
const minesCountEl = document.getElementById('mines-count');
const minesTimerEl = document.getElementById('mines-timer');
const minesRestartBtn = document.getElementById('mines-restart');
const minesDifficultySel = document.getElementById('mines-difficulty');

let minesGrid = [];
let minesConfig = { rows: 9, cols: 9, mines: 10 };
let minesState = {
    gameOver: false,
    firstClick: true,
    flags: 0,
    startTime: 0,
    timerInterval: null
};

function initMinesweeper() {
    console.log('[MINESWEEPER] Init called');
    if (!minesDifficultySel || !minesGridEl) {
        console.error('[MINESWEEPER] Missing DOM elements');
        return;
    }
    const diff = minesDifficultySel.value;
    if (diff === 'easy') minesConfig = { rows: 9, cols: 9, mines: 10 };
    else if (diff === 'medium') minesConfig = { rows: 16, cols: 16, mines: 40 };
    else if (diff === 'hard') minesConfig = { rows: 16, cols: 30, mines: 99 };

    minesState = {
        gameOver: false,
        firstClick: true,
        flags: 0,
        startTime: 0,
        timerInterval: null
    };

    if (minesState.timerInterval) clearInterval(minesState.timerInterval);
    minesTimerEl.textContent = '0';
    minesCountEl.textContent = minesConfig.mines;

    createMinesGrid();
}

function createMinesGrid() {
    minesGridEl.innerHTML = '';
    minesGrid = [];

    for (let r = 0; r < minesConfig.rows; r++) {
        const row = [];
        const rowEl = document.createElement('div');
        rowEl.className = 'mine-row';

        for (let c = 0; c < minesConfig.cols; c++) {
            const cell = {
                r, c,
                isMine: false,
                isRevealed: false,
                isFlagged: false,
                neighborMines: 0,
                element: document.createElement('div')
            };

            cell.element.className = 'mine-cell';
            cell.element.addEventListener('click', () => handleMineClick(cell));
            cell.element.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                handleMineFlag(cell);
            });

            row.push(cell);
            rowEl.appendChild(cell.element);
        }
        minesGrid.push(row);
        minesGridEl.appendChild(rowEl);
    }
}

function placeMines(excludeCell) {
    let minesPlaced = 0;
    while (minesPlaced < minesConfig.mines) {
        const r = Math.floor(Math.random() * minesConfig.rows);
        const c = Math.floor(Math.random() * minesConfig.cols);

        // Don't place mine on first click or existing mine
        if (!minesGrid[r][c].isMine && (r !== excludeCell.r || c !== excludeCell.c)) {
            minesGrid[r][c].isMine = true;
            minesPlaced++;
        }
    }

    // Calculate numbers
    for (let r = 0; r < minesConfig.rows; r++) {
        for (let c = 0; c < minesConfig.cols; c++) {
            if (!minesGrid[r][c].isMine) {
                minesGrid[r][c].neighborMines = countNeighborMines(r, c);
            }
        }
    }
}

function countNeighborMines(r, c) {
    let count = 0;
    for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < minesConfig.rows && nc >= 0 && nc < minesConfig.cols) {
                if (minesGrid[nr][nc].isMine) count++;
            }
        }
    }
    return count;
}

function handleMineClick(cell) {
    if (minesState.gameOver || cell.isFlagged || cell.isRevealed) return;

    if (minesState.firstClick) {
        minesState.firstClick = false;
        placeMines(cell);
        startMinesTimer();
    }

    if (cell.isMine) {
        gameOverMines(false);
    } else {
        revealCell(cell);
        checkMinesWin();
    }
}

function handleMineFlag(cell) {
    if (minesState.gameOver || cell.isRevealed) return;

    if (cell.isFlagged) {
        cell.isFlagged = false;
        cell.element.classList.remove('flagged');
        cell.element.textContent = '';
        minesState.flags--;
    } else {
        cell.isFlagged = true;
        cell.element.classList.add('flagged');
        cell.element.textContent = '🚩';
        minesState.flags++;
    }
    minesCountEl.textContent = minesConfig.mines - minesState.flags;
}

function revealCell(cell) {
    if (cell.isRevealed || cell.isFlagged) return;

    cell.isRevealed = true;
    cell.element.classList.add('revealed');

    if (cell.neighborMines > 0) {
        cell.element.textContent = cell.neighborMines;
        cell.element.setAttribute('data-num', cell.neighborMines);
    } else {
        // Flood fill empty cells
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                const nr = cell.r + dr;
                const nc = cell.c + dc;
                if (nr >= 0 && nr < minesConfig.rows && nc >= 0 && nc < minesConfig.cols) {
                    revealCell(minesGrid[nr][nc]);
                }
            }
        }
    }
}

function startMinesTimer() {
    minesState.startTime = Date.now();
    minesState.timerInterval = setInterval(() => {
        const delta = Math.floor((Date.now() - minesState.startTime) / 1000);
        minesTimerEl.textContent = delta;
    }, 1000);
}

function gameOverMines(win) {
    minesState.gameOver = true;
    clearInterval(minesState.timerInterval);

    if (win) {
        minesCountEl.textContent = "WIN!";
        // Flag all mines
        minesGrid.forEach(row => row.forEach(cell => {
            if (cell.isMine && !cell.isFlagged) {
                cell.element.textContent = '🚩';
                cell.element.classList.add('flagged');
            }
        }));
    } else {
        minesCountEl.textContent = "LOSE";
        // Reveal all mines
        minesGrid.forEach(row => row.forEach(cell => {
            if (cell.isMine) {
                cell.element.classList.add('mine');
                cell.element.textContent = '💣';
            }
        }));
    }
}

function checkMinesWin() {
    let unrevealedSafe = 0;
    minesGrid.forEach(row => row.forEach(cell => {
        if (!cell.isMine && !cell.isRevealed) unrevealedSafe++;
    }));

    if (unrevealedSafe === 0) {
        gameOverMines(true);
    }
}

minesRestartBtn.addEventListener('click', initMinesweeper);
minesDifficultySel.addEventListener('change', initMinesweeper);
initMinesweeper();

function move2048(dir) {
    let moved = false;
    const newGrid = JSON.parse(JSON.stringify(grid2048));

    if (dir === 'left' || dir === 'right') {
        for (let i = 0; i < GRID_SIZE; i++) {
            const row = dir === 'left' ? newGrid[i] : newGrid[i].reverse();
            const merged = mergeRow(row);
            if (dir === 'right') merged.reverse();
            if (merged.changed) moved = true;
            newGrid[i] = merged.row;
        }
    } else {
        for (let j = 0; j < GRID_SIZE; j++) {
            const col = [];
            for (let i = 0; i < GRID_SIZE; i++) {
                col.push(newGrid[i][j]);
            }
            const oriented = dir === 'up' ? col : col.reverse();
            const merged = mergeRow(oriented);
            const result = dir === 'down' ? merged.row.reverse() : merged.row;
            if (merged.changed) moved = true;
            for (let i = 0; i < GRID_SIZE; i++) {
                newGrid[i][j] = result[i];
            }
        }
    }

    if (moved) {
        grid2048 = newGrid;
        addRandomTile();
        render2048();
        if (score2048 > best2048) {
            best2048 = score2048;
            best2048El.textContent = best2048;
            localStorage.setItem('2048Best', best2048);
        }
    }
}

function mergeRow(row) {
    let changed = false;
    const nonZero = row.filter(x => x !== 0);
    const merged = [];

    for (let i = 0; i < nonZero.length; i++) {
        if (i < nonZero.length - 1 && nonZero[i] === nonZero[i + 1]) {
            merged.push(nonZero[i] * 2);
            score2048 += nonZero[i] * 2;
            score2048El.textContent = score2048;
            i++;
            changed = true;
        } else {
            merged.push(nonZero[i]);
        }
    }

    while (merged.length < GRID_SIZE) {
        merged.push(0);
    }

    if (JSON.stringify(merged) !== JSON.stringify(row)) {
        changed = true;
    }

    return { row: merged, changed };
}

document.addEventListener('keydown', (e) => {
    const activeGame = document.querySelector('.game-container.active');
    if (!activeGame || activeGame.id !== 'game-2048') return;

    if (e.key === 'ArrowUp') {
        e.preventDefault();
        move2048('up');
    } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        move2048('down');
    } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        move2048('left');
    } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        move2048('right');
    }
});
