'use strict';

const { expect } = require('chai');
const config = require('../src/config/config');

describe('Configuration Loader Suite', () => {

    it('should correctly parse standard environment settings', () => {
        expect(config.env).to.exist;
        expect(config.port).to.be.a('number');
        expect(config.appUrl).to.match(/^https?:\/\//);
        expect(config.enabledProviders).to.be.an('array');
    });

    it('should contain valid JWT secret defaults', () => {
        expect(config.jwt.secret).to.exist;
        expect(config.jwt.secret.length).to.be.at.least(32);
    });

    it('should correctly structure nested provider configuration objects', () => {
        expect(config.nowpayments).to.have.property('apiKey');
        expect(config.nowpayments).to.have.property('ipnSecret');
        expect(config.nowpayments.sandbox).to.be.a('boolean');
    });
});