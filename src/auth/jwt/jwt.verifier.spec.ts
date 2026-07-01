import * as jwt from 'jsonwebtoken';
import { JwtVerifier, InvalidTokenError } from './jwt.verifier';

/**
 * Ciclo 4 — validação de JWT feita direito.
 *
 * O enunciado pede explicitamente: assinatura, exp E tolerância a clock skew.
 * Também travamos o algoritmo (rejeitar alg:none / algoritmo trocado), que é uma
 * falha de segurança clássica de guards ingênuos.
 */
describe('JwtVerifier', () => {
  const SECRET = 'shared-signing-secret';
  const verifier = new JwtVerifier({ secret: SECRET, clockToleranceSec: 30 });

  const sign = (payload: object, options: jwt.SignOptions = {}) =>
    jwt.sign(payload, SECRET, { algorithm: 'HS256', ...options });

  it('aceita um token válido e devolve as claims', () => {
    const token = sign({ sub: 'user-1' }, { expiresIn: '5m' });

    const claims = verifier.verify(token);

    expect(claims.sub).toBe('user-1');
  });

  it('rejeita token com assinatura inválida (segredo errado)', () => {
    const token = jwt.sign({ sub: 'user-1' }, 'segredo-errado', {
      algorithm: 'HS256',
    });

    expect(() => verifier.verify(token)).toThrow(InvalidTokenError);
  });

  it('rejeita token sem assinatura (alg:none)', () => {
    const token = jwt.sign({ sub: 'user-1' }, '', { algorithm: 'none' });

    expect(() => verifier.verify(token)).toThrow(InvalidTokenError);
  });

  it('rejeita token expirado ALÉM da tolerância de clock skew', () => {
    const token = sign({ sub: 'user-1' }, { expiresIn: -120 }); // expirou há 2min

    expect(() => verifier.verify(token)).toThrow(InvalidTokenError);
  });

  it('ACEITA token expirado há poucos segundos, DENTRO da tolerância (clock skew)', () => {
    const token = sign({ sub: 'user-1' }, { expiresIn: -10 }); // expirou há 10s; tolerância 30s

    const claims = verifier.verify(token);

    expect(claims.sub).toBe('user-1');
  });
});
