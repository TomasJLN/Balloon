'use strict';

const experienceDates = require('../database/experienceDates');

describe('Vigencia del catálogo demo', () => {
    test('abarca desde el año en curso hasta el final del siguiente', () => {
        expect(experienceDates(new Date(2027, 5, 15))).toEqual({
            startDate: '2027-01-01',
            endDate: '2028-12-31',
        });
    });

    test('el último día del año sigue habiendo margen', () => {
        const today = new Date(2026, 11, 31);
        expect(new Date(experienceDates(today).endDate) > today).toBe(true);
    });
});
