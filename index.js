const fs = require('fs');
const path = require('path');
const http = require('http');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode');

// SIRF IN 9 ALLOWED FRIENDS KE NUMBERS PAR HI BOT KAAM KAREGA
const allowedRawNumbers = [
    '919678801104',
    '919859700818',
    '919854301817',
    '918473825376',
    '917576935737',
    '919531022378',
    '917099479465',
    '919181503698',
    '919395007617'
];

const BOT_NAME = 'Horizon';
const BOT_HEADER = "🤖 *Hi, I am Horizon — Saidul's automated bot.*";
const HUMAN_PAUSE_MS = 5 * 60 * 1000;
const AUTH_DIR = path.join(process.cwd(), '.wwebjs_auth');
const ORDERS_FILE = path.join(process.cwd(), 'orders.json');

function normalizeDigits(val) {
    return String(val || '').replace(/\D/g, '');
}

const allowedSet = new Set(
    allowedRawNumbers.map(normalizeDigits).filter(Boolean)
);

const userSessions = new Map();

function getSession(userKey) {
    if (!userSessions.has(userKey)) {
        userSessions.set(userKey, {
            stage: 'IDLE',
            draft: {},
            humanActiveUntil: 0,
            manualPaused: false,
            lastBotReplyAt: 0
        });
    }
    return userSessions.get(userKey);
}

function saveOrderRecord(record) {
    try {
        let existing = [];
        if (fs.existsSync(ORDERS_FILE)) {
            const raw = fs.readFileSync(ORDERS_FILE, 'utf8');
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) existing = parsed;
        }
        existing.push({
            id: `ORD-${Date.now()}`,
            createdAt: new Date().toISOString(),
            ...record
        });
        fs.writeFileSync(ORDERS_FILE, JSON.stringify(existing, null, 2), 'utf8');
    } catch (err) {
        console.error('Order save warning:', err.message);
    }
}

function withIdentity(body) {
    return `${BOT_HEADER}\n\n${body}`;
}

function mainMenuText() {
    return withIdentity(
        'Main Saidul (Class X) ka personal & study assistant hoon. Hindi ya English mein baat kar sakte ho.\n\n' +
        '*Available Services & Tools:*\n' +
        '1️⃣ *Handwritten Notes → Clean PDF* (Neat typed notes & diagrams)\n' +
        '2️⃣ *Maths Formula & Logic Pack* (Step-by-step Class X tricks)\n' +
        '3️⃣ *Custom Study / Friend Request* (Assignments ya koi aur kaam)\n' +
        '4️⃣ *Rates & Process* (Pricing aur delivery details)\n' +
        '5️⃣ *Quick Class X Formulas* (Quadratic, AP, Trigonometry, Distance)\n' +
        '🧮 *Calculator:* Likho `calc (45 + 15) * 3`\n\n' +
        '_Commands: *menu* | *status* | *reset*_'
    );
}

function pricingText() {
    return withIdentity(
        '💰 *Saidul’s Class X Study Services — Rates & Process*\n\n' +
        '• *Handwritten Notes to Clean PDF:* ₹40–₹120 per chapter (pages ke hisaab se)\n' +
        '• *Maths Formula & Logic Pack:* ₹20–₹50 per chapter\n' +
        '• *Custom Work / Formatting:* Kaam dekh kar friendly rate\n\n' +
        'Shuru karne ke liye *1*, *2*, *3*, ya *5* bhejo.'
    );
}

function quickFormulasText() {
    return withIdentity(
        '📐 *Class X Quick Maths Formulas*\n\n' +
        '• *Quadratic Formula:* x = (-b ± √(b² - 4ac)) / 2a, Discriminant D = b² - 4ac\n' +
        '• *Arithmetic Progression (AP):* aₙ = a + (n - 1)d, Sₙ = (n / 2)[2a + (n - 1)d]\n' +
        '• *Trigonometry Core:* sin²θ + cos²θ = 1, 1 + tan²θ = sec²θ\n' +
        '• *Distance Formula:* √((x₂ - x₁)² + (y₂ - y₁)²)\n\n' +
        'Kisi chapter ka full pack chahiye toh *2* bhejo.'
    );
}

function tryCalculate(rawText) {
    let expr = rawText.trim();
    const hasPrefix = /^(calc|calculate|math|solve)\b/i.test(expr);
    if (hasPrefix) {
        expr = expr.replace(/^(calc|calculate|math|solve)\s*[:=-]?\s*/i, '');
    }

    expr = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/\^/g, '**');

    if (!expr || !/^[0-9+\-*/%.()\s]+$/.test(expr)) {
        return null;
    }
    if (!hasPrefix && !/[+\-*/%]/.test(expr)) {
        return null;
    }
    if (/\.\./.test(expr) || /[*/%]{3,}/.test(expr)) {
        return null;
    }

    try {
        const result = Function(`"use strict"; return (${expr});`)();
        if (typeof result === 'number' && Number.isFinite(result)) {
            const rounded = Math.round(result * 1000000) / 1000000;
            return { expression: expr, result: rounded };
        }
    } catch (e) {
        return null;
    }
    return null;
}

function getFriendlyReply(text) {
    if (/(kya haal|kaise ho|kaisa hai|how are you|sup|wassup)/i.test(text)) {
        return withIdentity(
            'Main ekdam badiya hoon! 😊 Saidul abhi apni Class X studies ya kaam mein busy ho sakta hai.\n\n' +
            'Agar tumhe *Notes PDF*, *Maths Pack*, *Formulas*, ya *Calculation* chahiye toh *menu* likho, warna apna message chhod do—Saidul dekh lega!'
        );
    }

    if (/(who are you|tum kaun|kaun ho|intro|about|kisne banaya)/i.test(text)) {
        return withIdentity(
            'Main *Horizon* hoon—Saidul (Class X) ka automated assistant. Main sirf uske selected 9 friends ke liye active hoon.\n\n' +
            'Options dekhne ke liye *menu* likho.'
        );
    }

    if (/(thank|shukriya|dhanyavad|thx|thanks)/i.test(text)) {
        return withIdentity(
            'You’re welcome! 🙌 Kabhi bhi notes, Maths formulas, ya calculation chahiye ho toh bas *menu* ya `calc ...` bhej dena.'
        );
    }

    if (/(bye|good night|gn|take care|milte hain)/i.test(text)) {
        return withIdentity(
            'Take care! 👋 Padhai achhe se karo. Jab zaroorat ho *menu* likh kar bula lena.'
        );
    }

    return null;
}

async function isAllowedSender(msg) {
    if (
        !msg.from ||
        msg.from.endsWith('@g.us') ||
        msg.from === 'status@broadcast' ||
        msg.from === '0@c.us'
    ) {
        return false;
    }

    const directDigits = normalizeDigits(msg.from.split('@')[0]);
    if (allowedSet.has(directDigits)) {
        return true;
    }

    try {
        const contact = await msg.getContact();
        const contactNumber = normalizeDigits(contact && contact.number);
        const contactIdDigits = normalizeDigits(
            contact && contact.id && contact.id._serialized
                ? contact.id._serialized.split('@')[0]
                : ''
        );

        if (allowedSet.has(contactNumber) || allowedSet.has(contactIdDigits)) {
            return true;
        }
    } catch (err) {
        return false;
    }

    return false;
}

async function handleAutomatedFlow(msg, session, rawText, userKey) {
    const text = rawText.toLowerCase().trim();
    const hasMedia = Boolean(msg.hasMedia);
    const now = Date.now();

    if (session.manualPaused) return;

    const isDirectBotCall =
        text === 'menu' ||
        text === 'start' ||
        text === 'horizon' ||
        text === 'bot' ||
        text === 'reset' ||
        text === 'status' ||
        text === '1' ||
        text === '2' ||
        text === '3' ||
        text === '4' ||
        text === '5' ||
        /^calc\b/i.test(text);

    if (!isDirectBotCall && session.stage === 'IDLE' && now < session.humanActiveUntil) {
        return;
    }

    if (text === 'reset' || text === 'restart' || text === 'cancel') {
        session.stage = 'IDLE';
        session.draft = {};
        session.lastBotReplyAt = now;
        await msg.reply(withIdentity('🔄 Session reset ho gaya hai.\n\nOptions dekhne ke liye *menu* bhejo.'));
        return;
    }

    if (text === 'status') {
        const savedInfo = Object.keys(session.draft).length
            ? JSON.stringify(session.draft)
            : 'Abhi koi pending request nahi hai';
        session.lastBotReplyAt = now;
        await msg.reply(
            withIdentity(
                `📌 *Session Status*\n` +
                `• Mode: *${session.stage}*\n` +
                `• Saved Details: ${savedInfo}\n\n` +
                `Naya start karne ke liye *menu* ya *reset* bhejo.`
            )
        );
        return;
    }

    const calcResult = tryCalculate(rawText);
    if (calcResult) {
        session.lastBotReplyAt = now;
        await msg.reply(
            withIdentity(
                `🧮 *Quick Calculation*\n` +
                `• Expression: \`${calcResult.expression}\`\n` +
                `• Answer: *${calcResult.result}*`
            )
        );
        return;
    }

    if (session.stage === 'NOTES_DETAILS') {
        const details = rawText || (hasMedia ? '[Handwritten Photo/File Received]' : '');
        const hasAttachment = Boolean(session.draft.hasAttachment || hasMedia);
        session.draft = { type: 'NOTES_TO_PDF', notesDetails: details, hasAttachment };
        session.stage = 'IDLE';
        session.lastBotReplyAt = now;

        saveOrderRecord({ userKey, ...session.draft });

        await msg.reply(
            withIdentity(
                '✅ *Notes Request Save Ho Gayi!*\n' +
                `• Details: ${details}\n` +
                `• Photo/File: ${hasAttachment ? 'Mil gayi hai ✓' : 'Text note hua hai'}\n\n` +
                'Saidul free hote hi isko clean PDF mein convert karke bhej dega. Aur kuch chahiye toh *menu* likho.'
            )
        );
        return;
    }

    if (session.stage === 'MATHS_CHAPTER') {
        session.draft = { type: 'MATHS_PACK', mathsChapter: rawText };
        session.stage = 'IDLE';
        session.lastBotReplyAt = now;

        saveOrderRecord({ userKey, ...session.draft });

        await msg.reply(
            withIdentity(
                `📐 *Maths Pack Request Recorded: ${rawText}*\n` +
                '• Important Class X formulas & rules\n' +
                '• Step-by-step logical solutions\n\n' +
                'Aur chapter ke liye *2* bhejo, ya *menu* likho.'
            )
        );
        return;
    }

    if (session.stage === 'CUSTOM_REQ') {
        const summary = rawText || (hasMedia ? '[Attachment Received]' : '');
        session.draft = { type: 'CUSTOM_REQUEST', customRequest: summary };
        session.stage = 'IDLE';
        session.lastBotReplyAt = now;

        saveOrderRecord({ userKey, ...session.draft });

        await msg.reply(
            withIdentity(
                '✍️ *Request Logged!*\n' +
                `• Note: ${summary}\n\n` +
                'Saidul isko check karke jaldi reply karega. Options ke liye *menu* likho.'
            )
        );
        return;
    }

    if (text === 'menu' || text === 'start' || text === 'horizon' || text === 'bot') {
        session.stage = 'IDLE';
        session.lastBotReplyAt = now;
        await msg.reply(mainMenuText());
        return;
    }

    if (
        /^(hi|hello|hey|namaste|salam|assalam)/i.test(text) &&
        now - session.lastBotReplyAt > 15 * 60 * 1000
    ) {
        session.lastBotReplyAt = now;
        await msg.reply(mainMenuText());
        return;
    }

    if (text === '1' || /\b(note|notes|pdf|handwritten|computerize)\b/i.test(text)) {
        session.stage = 'NOTES_DETAILS';
        if (hasMedia) session.draft.hasAttachment = true;
        session.lastBotReplyAt = now;
        await msg.reply(
            withIdentity(
                '📄 *Service 1: Handwritten Notes → Clean PDF*\n' +
                'Ek message mein batao:\n' +
                '1. Subject aur Chapter\n' +
                '2. Kitne pages hain\n' +
                '3. Kab tak chahiye'
            )
        );
        return;
    }

    if (text === '2' || /\b(math|maths|pack|trigonometry|algebra|geometry|logic)\b/i.test(text)) {
        session.stage = 'MATHS_CHAPTER';
        session.lastBotReplyAt = now;
        await msg.reply(
            withIdentity(
                '📐 *Service 2: Class X Maths Formula & Logic Pack*\n' +
                'Kis chapter ka pack chahiye?'
            )
        );
        return;
    }

    if (text === '3' || /\b(custom|assignment|sheet|project|kaam)\b/i.test(text)) {
        session.stage = 'CUSTOM_REQ';
        session.lastBotReplyAt = now;
        await msg.reply(
            withIdentity(
                '✍️ *Service 3: Custom Study / Work Help*\n' +
                'Apni requirement detail mein likh kar bhejo.'
            )
        );
        return;
    }

    if (text === '4' || /\b(price|prices|rate|rates|cost|charge|fees|kitna)\b/i.test(text)) {
        session.lastBotReplyAt = now;
        await msg.reply(pricingText());
        return;
    }

    if (text === '5' || /\b(formula|formulas|ap|quadratic)\b/i.test(text)) {
        session.lastBotReplyAt = now;
        await msg.reply(quickFormulasText());
        return;
    }

    const friendly = getFriendlyReply(text);
    if (friendly) {
        session.lastBotReplyAt = now;
        await msg.reply(friendly);
    }
}

function findChromeExecutable() {
    const candidateRoots = [
        path.join(process.cwd(), '.cache', 'puppeteer'),
        '/opt/render/.cache/puppeteer',
        '/opt/render/project/src/.cache/puppeteer',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
    ];

    for (const candidate of candidateRoots) {
        if (!fs.existsSync(candidate)) continue;

        const stat = fs.statSync(candidate);
        if (stat.isFile()) {
            return candidate;
        }

        const stack = [candidate];
        while (stack.length > 0) {
            const current = stack.pop();
            const entries = fs.readdirSync(current, { withFileTypes: true });
            for (const entry of entries) {
                const fullPath = path.join(current, entry.name);
                if (entry.isDirectory()) {
                    stack.push(fullPath);
                } else if (entry.name === 'chrome' || entry.name === 'chrome.exe') {
                    return fullPath;
                }
            }
        }
    }

    return null;
}

function cleanStaleLocks(dir) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            cleanStaleLocks(fullPath);
        } else if (
            entry.name === 'SingletonLock' ||
            entry.name === 'SingletonSocket' ||
            entry.name === 'SingletonCookie'
        ) {
            try {
                fs.unlinkSync(fullPath);
            } catch (_) {}
        }
    }
}

let latestQrString = null;
let botStatusText = 'Starting...';

const PORT = process.env.PORT || 3000;
http.createServer(async (req, res) => {
    const reqPath = (req.url || '/').split('?')[0];

    if (reqPath === '/qr') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        if (botStatusText === 'READY') {
            res.end(`
                <!DOCTYPE html>
                <html><head><meta charset="utf-8"><title>${BOT_NAME} QR</title></head>
                <body style="font-family:Arial,sans-serif;text-align:center;padding:40px;background:#111;color:#fff;">
                <h2>✅ ${BOT_NAME} is LIVE & Connected!</h2>
                <p>WhatsApp session active hai.</p>
                </body></html>
            `);
            return;
        }
        if (!latestQrString || typeof latestQrString !== 'string' || latestQrString.length < 20) {
            res.end(`
                <!DOCTYPE html>
                <html><head><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>${BOT_NAME} QR</title></head>
                <body style="font-family:Arial,sans-serif;text-align:center;padding:40px;background:#111;color:#fff;">
                <h2>⏳ QR generate ho raha hai...</h2>
                <p>Current Status: <b>${botStatusText}</b></p>
                <p>3 second mein automatic refresh hoga.</p>
                <button onclick="location.reload()" style="padding:10px 18px;font-size:15px;cursor:pointer;">Refresh Now</button>
                </body></html>
            `);
            return;
        }
        try {
            const qrSvg = await QRCode.toString(latestQrString, {
                type: 'svg',
                errorCorrectionLevel: 'M',
                margin: 2,
                width: 300
            });
            res.end(`
                <!DOCTYPE html>
                <html><head><meta charset="utf-8"><title>${BOT_NAME} QR</title></head>
                <body style="font-family:Arial,sans-serif;text-align:center;padding:24px;background:#111;color:#fff;">
                <h2>📱 Scan QR for ${BOT_NAME}</h2>
                <p>WhatsApp &gt; Linked devices &gt; Link a device se scan karo</p>
                <p>Status: <b>${botStatusText}</b></p>
                <div style="display:inline-block;background:#fff;padding:14px;border-radius:12px;max-width:330px;">
                    ${qrSvg}
                </div>
                <div style="margin-top:16px;">
                    <button onclick="location.reload()" style="padding:10px 18px;font-size:15px;cursor:pointer;">Refresh QR</button>
                </div>
                </body></html>
            `);
        } catch (e) {
            res.end(`<pre>QR SVG error: ${e.message}</pre>`);
        }
        return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(`${BOT_NAME} status: ${botStatusText}`);
}).listen(PORT, () => {
    console.log(`🌐 HTTP server listening on port ${PORT}`);
});

cleanStaleLocks(AUTH_DIR);

const detectedChrome = findChromeExecutable();
console.log('🔎 Detected browser path:', detectedChrome || 'Puppeteer default');

const puppeteerConfig = {
    headless: true,
    protocolTimeout: 180000,
    args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--single-process',
        '--disable-gpu',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-default-apps',
        '--disable-sync',
        '--disable-translate',
        '--disable-features=TranslateUI,BlinkGenPropertyTrees',
        '--disable-blink-features=AutomationControlled',
        '--renderer-process-limit=1',
        '--mute-audio',
        '--js-flags=--max-old-space-size=192'
    ]
};

if (detectedChrome) {
    puppeteerConfig.executablePath = detectedChrome;
}

const client = new Client({
    authStrategy: new LocalAuth({
        dataPath: AUTH_DIR
    }),
    puppeteer: puppeteerConfig
});

client.on('qr', (qr) => {
    latestQrString = qr;
    botStatusText = 'QR_READY (Scan in WhatsApp)';
    console.log('📱 QR ready! Open /qr in browser:');
    qrcodeTerminal.generate(qr, { small: true });
});

client.on('loading_screen', (percent, message) => {
    botStatusText = `LOADING_${percent}%`;
    console.log(`⏳ Loading WhatsApp... ${percent}% ${message || ''}`);
});

client.on('authenticated', () => {
    latestQrString = null;
    botStatusText = 'AUTHENTICATED_SYNCING';
    console.log('🔐 WhatsApp authenticated! Syncing session...');
});

client.on('ready', () => {
    latestQrString = null;
    botStatusText = 'READY';
    console.log(`✅ ${BOT_NAME} is live on cloud!`);
});

client.on('auth_failure', (msg) => {
    botStatusText = 'AUTH_FAILURE';
    console.error('❌ Auth failure:', msg);
});

client.on('disconnected', (reason) => {
    botStatusText = `DISCONNECTED_${reason}`;
    console.log('⚠️ Disconnected:', reason);
});

client.on('message_create', async (msg) => {
    if (!msg.fromMe || !msg.to) return;
    if (msg.to.endsWith('@g.us') || msg.to === 'status@broadcast') return;

    const targetDigits = normalizeDigits(msg.to.split('@')[0]);
    if (!allowedSet.has(targetDigits)) return;

    const session = getSession(targetDigits);
    const outgoing = (msg.body || '').trim().toLowerCase();

    if (outgoing === '!pause') {
        session.manualPaused = true;
        return;
    }
    if (outgoing === '!resume') {
        session.manualPaused = false;
        session.humanActiveUntil = 0;
        return;
    }
    session.humanActiveUntil = Date.now() + HUMAN_PAUSE_MS;
});

client.on('message', async (msg) => {
    if (msg.fromMe) return;
    const allowed = await isAllowedSender(msg);
    if (!allowed) return;

    const userKey = normalizeDigits(msg.from.split('@')[0]);
    const session = getSession(userKey);
    const rawText = msg.body || '';

    try {
        await handleAutomatedFlow(msg, session, rawText, userKey);
    } catch (err) {
        console.error('Bot reply error:', err.message);
    }
});

async function startBotWithRetry(attempt = 1) {
    try {
        botStatusText = `STARTING_ATTEMPT_${attempt}`;
        console.log(`🚀 Starting ${BOT_NAME} (Attempt ${attempt})...`);
        await client.initialize();
    } catch (err) {
        botStatusText = `ERROR_${err.message}`;
        console.error(`❌ Initialize error (Attempt ${attempt}):`, err.message);
        cleanStaleLocks(AUTH_DIR);
        if (attempt < 3) {
            setTimeout(() => startBotWithRetry(attempt + 1), 5000);
        }
    }
}

startBotWithRetry();
