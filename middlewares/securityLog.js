'use strict';

const fs = require('fs/promises');
const path = require('path');

const RETENTION_DAYS = 30;
const MAX_DAILY_BYTES = 10 * 1024 * 1024;
const MAX_PER_MINUTE = 10; // por IP y tipo de evento
const DAY_MS = 24 * 60 * 60 * 1000;
const FILE_PATTERN = /^security-(\d{4}-\d{2}-\d{2})\.log$/;

// En los tests no se escribe nada salvo que se indique una carpeta
const getLogDir = () =>
    process.env.SECURITY_LOG_DIR ||
    (process.env.NODE_ENV === 'test' ? null : path.join(__dirname, '..', 'logs'));

let currentDay = null;
let writtenBytes = 0;
let minute = 0;
let counters = new Map();

// Evita que una avalancha de peticiones llene el disco
const isThrottled = (event, ip, now) => {
    const thisMinute = Math.floor(now / 60000);
    if (thisMinute !== minute) {
        minute = thisMinute;
        counters = new Map();
    }
    const key = `${event}|${ip}`;
    const count = (counters.get(key) || 0) + 1;
    counters.set(key, count);
    return count > MAX_PER_MINUTE;
};

const startDay = async (dir, day, now) => {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    for (const name of await fs.readdir(dir)) {
        const date = name.match(FILE_PATTERN)?.[1];
        if (date && now - Date.parse(date) > RETENTION_DAYS * DAY_MS) {
            await fs.unlink(path.join(dir, name));
        }
    }
    const stats = await fs.stat(path.join(dir, `security-${day}.log`)).catch(() => null);
    writtenBytes = stats ? stats.size : 0;
};

// Las escrituras van en cola para conservar el orden
let queue = Promise.resolve();

const writeEvent = (entry) => {
    const dir = getLogDir();
    const now = Date.now();
    if (!dir || isThrottled(entry.event, entry.ip, now)) return queue;

    const time = new Date(now).toISOString();
    const day = time.slice(0, 10);
    const line = `${JSON.stringify({ time, ...entry })}\n`;

    queue = queue
        .then(async () => {
            if (day !== currentDay) {
                await startDay(dir, day, now);
                currentDay = day;
            }
            if (writtenBytes + line.length > MAX_DAILY_BYTES) return;
            writtenBytes += line.length;
            await fs.appendFile(path.join(dir, `security-${day}.log`), line, { mode: 0o600 });
        })
        // Un fallo del registro nunca debe afectar a la respuesta
        .catch((error) => console.error('Registro de seguridad:', error.message));
    return queue;
};

const getEvent = (req, res, pathname) => {
    const status = res.statusCode;
    if (status >= 500) return 'server_error';
    if (status === 429) return 'rate_limited';
    if (status === 413) return 'upload_rejected';
    if (req.method === 'POST' && pathname === '/user/login') {
        if (status === 200) return 'login_ok';
        return status === 401 || status === 403 ? 'login_failed' : null;
    }
    // Sin cabecera es una visita sin sesión, no un intento
    if (status === 401) return req.headers.authorization ? 'auth_failed' : null;
    if (status === 403) return 'forbidden';
    if (res.locals.routeNotFound) return 'route_not_found';
    return null;
};

// Registra los eventos relevantes al terminar cada respuesta. Nunca guarda el
// cuerpo, la query, las cabeceras de sesión ni el email.
const securityLog = (req, res, next) => {
    const { ip } = req;
    const pathname = req.originalUrl.split('?')[0];

    res.on('finish', () => {
        const event = getEvent(req, res, pathname);
        if (!event) return;
        writeEvent({
            event,
            ip,
            method: req.method,
            path: pathname.replace(/(\/validate\/).+/, '$1***').slice(0, 200),
            status: res.statusCode,
            reason: event === 'login_ok' ? undefined : res.locals.securityReason,
            userAgent: req.headers['user-agent']?.slice(0, 200),
        });
    });
    next();
};

module.exports = securityLog;
module.exports.flush = () => queue;
