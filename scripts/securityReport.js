'use strict';

// Resumen del registro de seguridad: npm run security -- [días]
const fs = require('fs');
const path = require('path');

const days = Math.max(Number(process.argv[2]) || 7, 1);
const dir = process.env.SECURITY_LOG_DIR || path.join(__dirname, '..', 'logs');
const since = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);

const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => /^security-.+\.log$/.test(f) && f.slice(9, 19) >= since).sort()
    : [];

const events = files.flatMap((file) =>
    fs.readFileSync(path.join(dir, file), 'utf8').split('\n').flatMap((line) => {
        try {
            return line ? [JSON.parse(line)] : [];
        } catch {
            return []; // línea cortada
        }
    }),
);

const top = (items, limit = 10) => {
    const counts = new Map();
    for (const item of items) counts.set(item, (counts.get(item) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit);
};
const print = (title, rows) => {
    console.log(`\n${title}`);
    if (!rows.length) console.log('  (nada)');
    for (const [name, count] of rows) console.log(`  ${String(count).padStart(6)}  ${name}`);
};

const logins = events.filter((e) => e.event === 'login_ok');
const alerts = events.filter((e) => e.event !== 'login_ok');

console.log(`Registro de seguridad desde ${since} (${days} días)`);
console.log(`\nAccesos a la demo: ${logins.length} desde ${new Set(logins.map((e) => e.ip)).size} IP distintas`);
print('Accesos por día', top(logins.map((e) => e.time.slice(0, 10)), days).sort());
print('Incidencias por tipo', top(alerts.map((e) => e.event)));
print('IP con más incidencias', top(alerts.map((e) => e.ip)));
print('Rutas más atacadas', top(alerts.map((e) => `${e.method} ${e.path} (${e.status})`)));
