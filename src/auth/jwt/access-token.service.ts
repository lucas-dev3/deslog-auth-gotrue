import * as jwt from 'jsonwebtoken';

/** Assina o access token (JWT HS256) devolvido no login e em cada refresh. */
export class AccessTokenService {
  constructor(
    private readonly secret: string,
    private readonly ttlSec: number,
  ) {}

  sign(claims: {
    userId: string;
    sessionId: string;
    familyId: string;
  }): string {
    return jwt.sign(
      { sub: claims.userId, sid: claims.sessionId, fid: claims.familyId },
      this.secret,
      { algorithm: 'HS256', expiresIn: this.ttlSec },
    );
  }
}
