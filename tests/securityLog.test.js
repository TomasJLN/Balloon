'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DEMO_MODE = 'true';
process.env.SECRET = process.env.SECRET || 'secreto-de-test';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'balloon-log-'));
process.env.SECURITY_LOG_DIR = dir;

// Un registro antiguo que debe borrarse y otro reciente que debe conservarse
const day = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
fs.writeFileSync(path.join(dir, `security-${day(40)}.log`), '{}\n');
fs.writeFileSync(path.join(dir, `security-${day(5)}.log`), '{}\n');

const mockQuery = jest.fn();
jest.mock('../database/getDB', () =>
    jest.fn(async () => ({ query: mockQuery, release: jest.fn() })),
);

const bcrypt = require('bcrypt');
const request = require('supertest');
const app = require('../app');
const { flush } = require('../middlewares/securityLog');

const todayFile = path.join(dir, `security-${day(0)}.log`);
const readLog = async () => {
    await flush();
    return fs.existsSync(todayFile) ? fs.readFileSync(todayFile, 'utf8') : '';
};
const readEvents = async () =>
    (await readLog()).split('\n').filter(Boolean).map((line) => JSON.parse(line));

beforeEach(async () => {
    await flush();
    fs.rmSync(todayFile, { force: true });
    mockQuery.mockReset();
    mockQuery.mockResolvedValue([[]]);
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('Registro de seguridad', () => {
    test('registra un login fallido sin guardar email ni contraseña', async () => {
        await request(app)
            .post('/user/login?token=no-guardar')
            .send({ email: 'maria.lopez@demo.com', password: 'clave-secreta' });

        const [event] = await readEvents();
        expect(event).toMatchObject({ event: 'login_failed', status: 401, path: '/user/login' });
        expect(event.ip).toBeTruthy();
        expect(await readLog()).not.toMatch(/clave-secreta|maria\.lopez|no-guardar/);
    });

    test('registra un acceso correcto', async () => {
        const password = await bcrypt.hash('Demo1234!', 4);
        mockQuery.mockResolvedValue([[{ id: 1, password, active: 1, role: 'user' }]]);
        await request(app)
            .post('/user/login')
            .send({ email: 'maria.lopez@demo.com', password: 'Demo1234!' });

        expect((await readEvents()).map((e) => e.event)).toEqual(['login_ok']);
    });

    test('registra tokens falsos, CORS, escrituras en demo y rutas inexistentes', async () => {
        await request(app).get('/user').set('Authorization', 'Bearer token-falso');
        await request(app).get('/category').set('Origin', 'https://otro.example');
        await request(app).post('/newsletter');
        await request(app).get('/wp-login.php');

        const events = await readEvents();
        expect(events.map((e) => e.event)).toEqual([
            'auth_failed',
            'forbidden',
            'forbidden',
            'route_not_found',
        ]);
        expect(events[1].reason).toMatch(/CORS/);
        expect(events[2].reason).toMatch(/modo demo/);
        expect(await readLog()).not.toContain('token-falso');
    });

    test('no registra el uso normal ni las visitas sin sesión', async () => {
        await request(app).get('/category');
        await request(app).get('/user');

        expect(await readEvents()).toEqual([]);
    });

    test('limita los eventos repetidos de una misma IP', async () => {
        for (let i = 0; i < 25; i += 1) await request(app).get('/no-existe');

        const { length } = await readEvents();
        expect(length).toBeGreaterThan(0);
        // 10 por minuto; 20 si la prueba cruza un cambio de minuto
        expect(length).toBeLessThanOrEqual(20);
    });

    test('borra los registros de más de 30 días', async () => {
        await flush();
        const files = fs.readdirSync(dir);
        expect(files).not.toContain(`security-${day(40)}.log`);
        expect(files).toContain(`security-${day(5)}.log`);
    });
});
