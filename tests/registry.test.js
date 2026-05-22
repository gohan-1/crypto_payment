'use strict';

const { expect } = require('chai');
const registry = require('../src/services/gateway.registry');
const GatewayInterface = require('../src/services/gateway.interface');

class MockTestProvider extends GatewayInterface {
    get name() { return 'mocktest'; }
    get label() { return 'Mock Test Provider'; }
    async ping() { return { ok: true, latencyMs: 42 }; }
}

describe('Gateway Registry and Dynamic Loading Suite', () => {

    it('should correctly register and resolve a gateway provider instance', () => {
        const mockProvider = new MockTestProvider();

        registry.register(mockProvider);

        expect(registry.has('mocktest')).to.be.true;

        const resolved = registry.resolve('mocktest');
        expect(resolved).to.equal(mockProvider);

        registry.unregister('mocktest');
        expect(registry.has('mocktest')).to.be.false;
    });

    it('should throw an error when resolving an unregistered provider key', () => {
        expect(() => {
            registry.resolve('unregistered_payment_provider');
        }).to.throw(/is not registered/);
    });

    it('should enforce subclassing from GatewayInterface during registration', () => {
        const invalidProvider = {
            name: 'invalid',
            label: 'Invalid Gateway'
        };

        expect(() => {
            registry.register(invalidProvider);
        }).to.throw(TypeError);
    });
});