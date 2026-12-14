'use strict';

const fileUpload = require('express-fileupload');

const MAX_PHOTO_MB = 5;

// El archivo se carga entero en memoria: usar solo en las rutas que reciben
// fotos y siempre después de demoWriteDisabled e isAuth, para que nadie pueda
// consumir RAM sin haberse identificado.
const photoUpload = fileUpload({
    limits: { fileSize: MAX_PHOTO_MB * 1024 * 1024, files: 1 },
    abortOnLimit: true,
    limitHandler: (req, res) => {
        res.status(413).json({
            status: 'error',
            message: `La imagen no puede superar los ${MAX_PHOTO_MB} MB`,
        });
    },
});

module.exports = photoUpload;
