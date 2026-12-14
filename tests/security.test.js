'use strict';

process.env.DEMO_MODE = 'false';

const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

// Sin base de datos: aquí solo se comprueban los middlewares
const mockQuery = jest.fn();
jest.mock('../database/getDB', () =>
    jest.fn(async () => ({ query: mockQuery, release: jest.fn() })),
);

process.env.SECRET = process.env.SECRET || 'secreto-de-test';
const app = require('../app');

const MB = 1024 * 1024;
const authorization = () => `Bearer ${jwt.sign({ id: 1 }, process.env.SECRET)}`;

beforeEach(() => {
    process.env.DEMO_MODE = 'false';
    mockQuery.mockReset();
    // Suficiente para isAuth y userExists
    mockQuery.mockResolvedValue([
        [{ id: 1, active: 1, deleted: 0, role: 'user', avatar: null }],
    ]);
});

describe('Subida de fotos', () => {
    test('rechaza una imagen de más de 5 MB con 413', async () => {
        const res = await request(app)
            .put('/user/avatar')
            .set('Authorization', authorization())
            .attach('avatar', Buffer.alloc(6 * MB), 'grande.jpg');

        expect(res.statusCode).toBe(413);
        expect(res.body.message).toMatch(/5 MB/);
    });

    test('un archivo que no es una imagen devuelve 400', async () => {
        const res = await request(app)
            .put('/user/avatar')
            .set('Authorization', authorization())
            .attach('avatar', Buffer.from('no soy una imagen'), 'falsa.jpg');

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe('Error procesando la imagen');
    });

    test('en modo demo se bloquea con 403 antes de procesar el archivo', async () => {
        process.env.DEMO_MODE = 'true';
        const res = await request(app)
            .put('/user/avatar')
            .attach('avatar', Buffer.from('x'), 'foto.jpg');

        expect(res.statusCode).toBe(403);
    });

    test('las rutas sin fotos no procesan archivos', async () => {
        const res = await request(app)
            .post('/user/login')
            .attach('avatar', Buffer.from('x'), 'foto.jpg');

        expect(res.statusCode).not.toBe(200);
        expect(res.statusCode).not.toBe(413);
    });
});

describe('Errores internos', () => {
    test('un fallo de SQL no revela detalles al cliente', async () => {
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
        mockQuery.mockRejectedValue(new Error("Unknown column 'secreto' in 'field list'"));

        const res = await request(app).get('/category');

        expect(res.statusCode).toBe(500);
        expect(res.body).toEqual({
            status: 'error',
            message: 'Error interno del servidor',
        });
        expect(consoleError).toHaveBeenCalled();
        consoleError.mockRestore();
    });

    test('un origen no permitido por CORS devuelve 403', async () => {
        const res = await request(app).get('/category').set('Origin', 'https://otro.example');
        expect(res.statusCode).toBe(403);
    });
});

describe('Límite general de peticiones', () => {
    test('responde 429 al superar el máximo', async () => {
        const previous = process.env.API_RATE_LIMIT;
        process.env.API_RATE_LIMIT = '2';
        let apiLimiter;
        jest.isolateModules(() => {
            ({ apiLimiter } = require('../middlewares/rateLimiter'));
        });
        if (previous === undefined) delete process.env.API_RATE_LIMIT;
        else process.env.API_RATE_LIMIT = previous;

        const limited = express().use(apiLimiter, (req, res) => res.send('ok'));
        const codes = [];
        for (let i = 0; i < 3; i += 1) {
            codes.push((await request(limited).get('/')).statusCode);
        }

        expect(codes).toEqual([200, 200, 429]);
    });
});
