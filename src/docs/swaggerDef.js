const { version } = require('../../package.json');
const config = require('../config/config');

const swaggerDef = {
  openapi: '3.0.0',
  info: {
    title: 'node-express-boilerplate API documentation',
    version,
    license: {
      name: 'MIT',
      url: 'https://github.com/test/blob/master/LICENSE',
    },
  },
  servers: [
    {
      url: `http://localhost:${config.port}`,
    },
  ],
  components: {
    schemas: {
      // ============================
      // USER SCHEMA
      // ============================
      User: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            example: '5ebac534954b54139806c112',
          },
          email: {
            type: 'string',
            format: 'email',
            example: 'fake@example.com',
          },
          name: {
            type: 'string',
            example: 'fake name',
          },
          role: {
            type: 'string',
            enum: ['user', 'admin'],
            example: 'user',
          },
        },
      },

      // ============================
      // AUTH TOKEN SCHEMAS
      // ============================
      Token: {
        type: 'object',
        properties: {
          token: {
            type: 'string',
            example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
          },
          expires: {
            type: 'string',
            format: 'date-time',
            example: '2026-05-12T16:18:04.793Z',
          },
        },
      },

      AuthTokens: {
        type: 'object',
        properties: {
          access: {
            $ref: '#/components/schemas/Token',
          },
          refresh: {
            $ref: '#/components/schemas/Token',
          },
        },
      },

      // ============================
      // ERROR SCHEMA
      // ============================
      Error: {
        type: 'object',
        properties: {
          code: {
            type: 'number',
            example: 400,
          },
          message: {
            type: 'string',
            example: 'Validation error',
          },
        },
      },

      // ============================
      // PAYMENT SCHEMAS
      // ============================
      PaymentCreateResponse: {
        type: 'object',
        properties: {
          paymentId: {
            type: 'string',
            example: 'uuid-123',
          },
          gatewayPaymentId: {
            type: 'string',
            example: '5745944050',
          },
          payAddress: {
            type: 'string',
            example: '0x742d35Cc6634C0532925...',
          },
          payAmount: {
            type: 'string',
            example: '0.00823',
          },
          payCurrency: {
            type: 'string',
            example: 'eth',
          },
          networkFeeEstimate: {
            type: 'string',
            example: '0.00012',
          },
          expiresAt: {
            type: 'string',
            format: 'date-time',
            example: '2024-10-15T13:30:00.000Z',
          },
          status: {
            type: 'string',
            example: 'waiting',
          },
        },
      },

      Payment: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            example: 'uuid-123',
          },
          orderId: {
            type: 'string',
            example: 'order_1718234567_user42',
          },
          status: {
            type: 'string',
            enum: ['pending', 'waiting', 'confirming', 'confirmed', 'failed', 'expired'],
            example: 'confirming',
          },
          priceAmount: {
            type: 'string',
            example: '25.00',
          },
          priceCurrency: {
            type: 'string',
            example: 'usd',
          },
          payAmount: {
            type: 'string',
            example: '0.00823',
          },
          payCurrency: {
            type: 'string',
            example: 'eth',
          },
          payAddress: {
            type: 'string',
            example: '0x742d35...',
          },
          userWalletAddress: {
            type: 'string',
            example: '0xAbC...',
          },
          transactionHash: {
            type: 'string',
            nullable: true,
            example: '0xdef456...',
          },
          actuallyPaid: {
            type: 'number',
            nullable: true,
            example: 0.00823,
          },
          expiresAt: {
            type: 'string',
            format: 'date-time',
            example: '2024-10-15T13:30:00.000Z',
          },
          confirmedAt: {
            type: 'string',
            format: 'date-time',
            nullable: true,
            example: null,
          },
          createdAt: {
            type: 'string',
            format: 'date-time',
            example: '2024-10-15T13:10:00.000Z',
          },
        },
      },

      NowpaymentsWebhookPayload: {
        type: 'object',
        properties: {
          payment_id: {
            type: 'string',
            example: '5745944050',
          },
          payment_status: {
            type: 'string',
            enum: ['waiting', 'confirming', 'confirmed', 'finished', 'failed', 'expired', 'partially_paid'],
            example: 'confirmed',
          },
          pay_address: {
            type: 'string',
            example: '0x742d35...',
          },
          price_amount: {
            type: 'number',
            example: 25,
          },
          price_currency: {
            type: 'string',
            example: 'usd',
          },
          pay_amount: {
            type: 'number',
            example: 0.00823,
          },
          actually_paid: {
            type: 'number',
            example: 0.00823,
          },
          outcome_amount: {
            type: 'number',
            example: 25.0,
          },
          outcome_currency: {
            type: 'string',
            example: 'usdttrc20',
          },
          order_id: {
            type: 'string',
            example: 'order_1718234567_user42',
          },
          purchase_id: {
            type: 'string',
            example: '6194342332',
          },
        },
      },
    },

    // ============================
    // COMMON RESPONSES
    // ============================
    responses: {
      DuplicateEmail: {
        description: 'Email already taken',
        content: {
          'application/json': {
            schema: {
              $ref: '#/components/schemas/Error',
            },
            example: {
              code: 400,
              message: 'Email already taken',
            },
          },
        },
      },
      Unauthorized: {
        description: 'Unauthorized',
        content: {
          'application/json': {
            schema: {
              $ref: '#/components/schemas/Error',
            },
            example: {
              code: 401,
              message: 'Please authenticate',
            },
          },
        },
      },
      Forbidden: {
        description: 'Forbidden',
        content: {
          'application/json': {
            schema: {
              $ref: '#/components/schemas/Error',
            },
            example: {
              code: 403,
              message: 'Forbidden',
            },
          },
        },
      },
      NotFound: {
        description: 'Not found',
        content: {
          'application/json': {
            schema: {
              $ref: '#/components/schemas/Error',
            },
            example: {
              code: 404,
              message: 'Not found',
            },
          },
        },
      },
    },

    // ============================
    // SECURITY
    // ============================
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
};

module.exports = swaggerDef;