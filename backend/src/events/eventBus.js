'use strict';
const { EventEmitter } = require('events');
const logger = require('../config/logger');

/** In-process domain event bus (order.status_changed, payment.captured, product.restocked ...). */
class EventBus extends EventEmitter {
  emitSafe(event, payload) {
    for (const listener of this.listeners(event)) {
      Promise.resolve()
        .then(() => listener(payload))
        .catch((err) => logger.error({ event, err: err.message }, 'Event listener failed'));
    }
  }
}

const bus = new EventBus();
bus.setMaxListeners(50);

const EVENTS = Object.freeze({
  ORDER_CREATED: 'order.created',
  ORDER_STATUS_CHANGED: 'order.status_changed',
  PAYMENT_CAPTURED: 'payment.captured',
  PAYMENT_FAILED: 'payment.failed',
  RETURN_DECIDED: 'return.decided',
  REFUND_INITIATED: 'refund.initiated',
  STOCK_CHANGED: 'stock.changed',
  PRICE_CHANGED: 'price.changed',
  SUPPORT_REPLY: 'support.reply',
});

module.exports = { bus, EVENTS };
