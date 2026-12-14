require('dotenv').config();
const app = require('./app');

const PORT = process.env.PORT || 4000;
// Solo local por defecto: en producción el acceso público pasa siempre por nginx
const HOST = process.env.HOST || '127.0.0.1';

// en Express5 app.listen pasa los errores a este callback
const server = app.listen(PORT, HOST, (error) => {
    if (error) {
        throw error; // ej. puerto en uso
    }
    console.log(`Servidor escuchando en http://${HOST}:${PORT}`);
});

module.exports = server;
