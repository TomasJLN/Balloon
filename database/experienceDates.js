'use strict';

// Vigencia del catálogo demo, relativa a hoy para que nunca caduque por una
// fecha fija: del 1 de enero de este año al 31 de diciembre del siguiente.
const experienceDates = (today = new Date()) => {
    const year = today.getFullYear();
    return { startDate: `${year}-01-01`, endDate: `${year + 1}-12-31` };
};

module.exports = experienceDates;
