/**
 * Configuração central da autenticação.
 *
 * O segredo de assinatura é COMPARTILHADO por API/Worker/Front (como descreve o
 * enunciado). Em produção vem de variável de ambiente; aqui há um default só para
 * rodar o exemplo. Drift desse valor entre réplicas é uma das hipóteses de 401
 * "aleatório" — ver README.
 */
export const AUTH_CONFIG = {
  secret: process.env.JWT_SECRET ?? 'dev-shared-signing-secret-change-me',
  /** TTL curto do access token — força refresh frequente (onde a corrida aparece). */
  accessTokenTtlSec: 60 * 15,
  /** Tolerância a clock skew entre servidores, em segundos. */
  clockToleranceSec: 30,
  /** Janela de tolerância para reapresentação do refresh token recém-rotacionado. */
  graceWindowMs: 10_000,
  /** Latência simulada do round-trip com o GoTrue (onde vive a corrida). */
  storeLatencyMs: 5,
};

/** Token de injeção para o sink de eventos — permite trocá-lo em testes. */
export const AUTH_EVENT_SINK = Symbol('AUTH_EVENT_SINK');
