'use strict';

const { expect } = require('chai');
const sinon = require('sinon');
const { handleWebhook } = require('../src/controllers/payments.controller');
const paymentsService = require('../src/services/payments.service');
const registry = require('../src/services/gateway.registry');
const prisma = require('../src/config/database');

describe('Webhook Processing & Resilience Suite', () => {

    afterEach(() => {
        sinon.restore();
    });

    it('handleWebhook controller should immediately respond 200 and process in background', async () => {
        let statusCode = null;
        let responseJson = null;

        const res = {
            status(code) { statusCode = code; return this; },
            json(payload) { responseJson = payload; return this; }
        };

        const req = {
            params: { provider: 'triplea' },
            rawBody: Buffer.from('{"id":"evt_123"}'),
            headers: { 'x-signature': 'sig123' },
            body: { id: 'evt_123' }
        };

        sinon.stub(registry, 'has').returns(true);

        const processWebhookStub = sinon.stub(paymentsService, 'processWebhook').callsFake(
            async (provider, rawBody, headers, body) => {
                expect(provider).to.equal('triplea');
                expect(body).to.deep.equal({ id: 'evt_123' });
                return { ok: true };
            }
        );

        await handleWebhook(req, res, () => {});

        expect(statusCode).to.equal(200, 'Controller must respond with HTTP 200 immediately');
        expect(responseJson.success).to.be.true;
        expect(processWebhookStub.calledOnce).to.be.true;
    });

    it('processWebhook service should reject webhook if signature is invalid', async () => {
        const mockProvider = {
            name: 'mockwebhook',
            label: 'Mock Webhook Provider',
            verifyWebhookSignature: () => false,
            normalizeWebhookPayload: () => ({ gatewayPaymentId: 'pay_123', rawStatus: 'paid' })
        };

        registry.register(mockProvider);

        try {
            const result = await paymentsService.processWebhook(
                'mockwebhook',
                'raw_body',
                { 'x-signature': 'bad_sig' },
                { pay_id: 'pay_123' }
            );

            expect(result.ok).to.be.false;
            expect(result.reason).to.equal('invalid_signature');
        } finally {
            registry.unregister('mockwebhook');
        }
    });

    it('processWebhook service should safely map status and update DB when payment is verified', async () => {
        const mockProvider = {
            name: 'mocksuccess',
            label: 'Mock Success Provider',
            verifyWebhookSignature: () => true,
            verifyCallbackToken: () => true,
            normalizeWebhookPayload: () => ({
                gatewayPaymentId: 'gw_pay_abc',
                orderId: 'order_abc',
                rawStatus: 'paid',
                normalizedStatus: 'CONFIRMED',
                payAmount: '0.005',
                transactionHash: '0xhash123'
            })
        };

        registry.register(mockProvider);

        sinon.stub(prisma.webhookEvent, 'create').resolves({ id: 'evt_123' });
        sinon.stub(prisma.payment, 'findUnique').resolves({
            id: 'pay_record_123',
            gatewayPaymentId: 'gw_pay_abc',
            status: 'WAITING',
            callbackToken: 'tok123'
        });

        let updatedStatus = null;
        let updatedTxHash = null;

        sinon.stub(prisma.payment, 'update').callsFake(async (params) => {
            updatedStatus = params.data.status;
            updatedTxHash = params.data.transactionHash;
            return { id: 'pay_record_123' };
        });

        sinon.stub(prisma.webhookEvent, 'updateMany').resolves({ count: 1 });

        try {
            const result = await paymentsService.processWebhook(
                'mocksuccess',
                'raw_body',
                { 'x-sig': 'good' },
                { id: 'gw_pay_abc' }
            );

            expect(result.ok).to.be.true;
            expect(updatedStatus).to.equal('CONFIRMED');
            expect(updatedTxHash).to.equal('0xhash123');
        } finally {
            registry.unregister('mocksuccess');
        }
    });
});