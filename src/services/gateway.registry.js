'use strict';

const logger           = require('../config/logger');
const GatewayInterface = require('./gateway.interface');

/**
 * GATEWAY REGISTRY
 *
 * Central store of all active payment provider plugins.
 * The rest of your app only talks to this registry — never to a provider directly.
 *
 * Usage:
 *   registry.register(new NowpaymentsProvider());
 *   registry.register(new CoinbaseProvider());
 *
 *   const provider = registry.resolve('nowpayments');
 *   registry.unregister('coinbase');
 *   registry.list();  // ['nowpayments']
 */
class GatewayRegistry {
  constructor() {
    /** @type {Map<string, GatewayInterface>} */
    this._providers = new Map();
  }

  // ── Register ─────────────────────────────────────────────────────────────

  /**
   * Register a provider plugin.
   * Throws if the provider doesn't implement GatewayInterface
   * or if a provider with the same name is already registered.
   *
   * @param {GatewayInterface} provider
   */
  register(provider) {
    if (!(provider instanceof GatewayInterface)) {
      throw new TypeError(
        `Provider "${provider?.constructor?.name}" must extend GatewayInterface`
      );
    }

    const key = provider.name;
    
    if (!key || typeof key !== 'string') {
      throw new TypeError('Provider must have a non-empty string name getter');
    }

    if (this._providers.has(key)) {
      throw new Error(
        `Provider "${key}" is already registered. Call unregister("${key}") first.`
      );
    }

    this._providers.set(key, provider);
    logger.info(`[gateway-registry] ✓ Registered provider: ${key} (${provider.label})`);
  }

  // ── Unregister ────────────────────────────────────────────────────────────

  /**
   * Remove a provider from the registry.
   * Silently succeeds if the provider wasn't registered.
   *
   * @param {string} name
   */
  unregister(name) {
    if (this._providers.has(name)) {
      this._providers.delete(name);
      logger.info(`[gateway-registry] ✗ Unregistered provider: ${name}`);
    } else {
      logger.warn(`[gateway-registry] unregister("${name}") — provider not found, skipping`);
    }
  }

  // ── Resolve ───────────────────────────────────────────────────────────────

  /**
   * Resolve a provider by name.
   * Throws a clear error if the provider isn't registered,
   * so the caller gets a 502 rather than a cryptic undefined error.
   *
   * @param {string} name
   * @returns {GatewayInterface}
   */
  resolve(name) {
    const provider = this._providers.get(name);
    if (!provider) {
      const available = [...this._providers.keys()].join(', ') || 'none';
      throw new Error(
        `Payment provider "${name}" is not registered. Available: [${available}]`
      );
    }
    return provider;
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Return names of all currently registered providers.
   * @returns {string[]}
   */
  list() {
    return [...this._providers.keys()];
  }

  /**
   * Check whether a provider is registered.
   * @param {string} name
   * @returns {boolean}
   */
  has(name) {
    return this._providers.has(name);
  }

  /**
   * Ping all registered providers and return their health status.
   * Useful for a /health endpoint that reports per-gateway status.
   *
   * @returns {Promise<Array<{ name: string, label: string, ok: boolean, latencyMs: number, error?: string }>>}
   */
  async pingAll() {
    const results = await Promise.allSettled(
      [...this._providers.values()].map(async (provider) => {
        const result = await provider.ping();
        return { name: provider.name, label: provider.label, ...result };
      })
    );

    return results.map((r, i) => {
      const name = [...this._providers.keys()][i];
      if (r.status === 'fulfilled') return r.value;
      return { name, label: name, ok: false, latencyMs: 0, error: r.reason?.message };
    });
  }
}

// Export a singleton — the whole app shares one registry
module.exports = new GatewayRegistry();