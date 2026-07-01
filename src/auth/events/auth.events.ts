/**
 * Observabilidade dos eventos de autenticação (Entregável 3).
 *
 * Logs ESTRUTURADOS e correlacionáveis — não `console.log('refresh')`. Cada evento
 * carrega os campos que permitem, num Datadog/Grafana/Loki, plotar a corrida
 * acontecendo e separar as hipóteses do diferencial pelo `reason` do 401.
 */

export type RefreshOutcome =
  | 'rotated' // rotação normal bem-sucedida
  | 'reused_within_grace' // token reapresentado dentro da janela de tolerância
  | 'single_flight_joined' // requisição concorrente pegou carona na rotação em voo
  | 'rejected'; // rotação recusada (reuso fora da janela, token desconhecido, etc.)

export interface RefreshEvent {
  event: 'refresh';
  outcome: RefreshOutcome;
  userId?: string;
  sessionId?: string;
  familyId?: string;
  reason?: string;
  latencyMs: number;
}

export interface AuthRejectedEvent {
  event: 'auth_rejected';
  reason: string; // expired | invalid_signature | algorithm_not_allowed | malformed | missing_token
  path?: string;
}

export type AuthEvent = RefreshEvent | AuthRejectedEvent;

/** Destino dos eventos. Injetável para testes; em produção serializa como JSON. */
export type AuthEventSink = (event: AuthEvent) => void;

export const consoleSink: AuthEventSink = (event) => {
  // Uma linha JSON por evento — pronto para ingestão por qualquer coletor de logs.
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...event }));
};
