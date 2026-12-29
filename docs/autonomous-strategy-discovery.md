# Autonomous strategy discovery registry

The scheduled worker ingests the existing DERIV and QUANT 1 candidate streams into separate strategy registries. It creates versioned `discovered` records and immutable discovery events, preserving the source candidate IDs, observed markets and timeframes.

This is deliberately not a promotion worker. A candidate is not evidence of a successful trade. The worker never fabricates backtest, holdout, stress, walk-forward or paper-trading metrics, and it never confirms a signal or opens a portfolio position. Automatic promotion is explicitly disabled for both engines until the evidence-producing validation and paper-trading pipeline has been implemented and verified.

- Schedule: every 30 minutes.
- Authentication: existing Vault-backed worker secret, verified by the database RPC.
- Isolation: separate `engine_id` namespaces for DERIV and QUANT_1.
- Real orders: disabled.
