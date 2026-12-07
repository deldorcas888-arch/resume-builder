export function createOrdersRepository(pool) {
  return {
    async createPendingOrder(order) {
      const { rows } = await pool.query(
        `INSERT INTO resume_orders
          (order_id, template, amount_toea, currency, access_token_hash)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING order_id, template, amount_toea, currency, status, access_token_hash, created_at`,
        [order.id, order.template, order.amountToea, order.currency, order.accessTokenHash]
      );
      return mapOrder(rows[0]);
    },

    async findOrderById(id) {
      const { rows } = await pool.query(
        `SELECT order_id, template, amount_toea, currency, status, access_token_hash, created_at
         FROM resume_orders
         WHERE order_id = $1`,
        [id]
      );
      return rows[0] ? mapOrder(rows[0]) : null;
    }
  };
}

function mapOrder(row) {
  return {
    id: row.order_id,
    template: row.template,
    amountToea: row.amount_toea,
    currency: row.currency,
    status: row.status,
    accessTokenHash: row.access_token_hash,
    createdAt: row.created_at
  };
}
