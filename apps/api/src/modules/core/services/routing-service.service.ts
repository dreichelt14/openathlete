import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { type RoutingCredential } from '@openathlete/database';
import {
  type ApiEnvSchemaType,
  ROUTING_ERROR,
  ROUTING_USES,
  type RoutingQuota,
  type RoutingServiceStatusDto,
  routingQuotaSchema,
} from '@openathlete/shared';

import {
  AiCredentialCipher,
  apiKeyHint,
} from 'src/modules/ai/services/ai-credential-cipher';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  type RoutingCheck,
  RoutingServiceClient,
} from './routing-service.client';

const DISCONNECTED: RoutingServiceStatusDto = {
  state: 'disconnected',
  keyHint: null,
  quotas: [],
  checkedAt: null,
};

/** What is known after a check: an answer without numbers keeps the last ones. */
export function mergeQuotas(
  known: RoutingQuota[],
  checks: RoutingCheck[],
): RoutingQuota[] {
  return ROUTING_USES.map((use) => {
    const last = known.find((quota) => quota.use === use);
    const check = checks.find((item) => item.use === use);
    // A minute's limit may be what the headers of a 429 are about
    const said =
      check?.outcome === 'answered' || check?.outcome === 'exhausted'
        ? check
        : undefined;
    return {
      use,
      limit: said?.limit ?? last?.limit ?? null,
      remaining: said?.remaining ?? last?.remaining ?? null,
      resetsAt: said?.resetsAt ?? last?.resetsAt ?? null,
    };
  });
}

/** The full limit is back once its time has passed, without asking again. */
export function currentQuotas(quotas: RoutingQuota[], now: Date) {
  return quotas.map((quota) =>
    quota.resetsAt && new Date(quota.resetsAt) <= now
      ? { ...quota, remaining: quota.limit, resetsAt: null }
      : quota,
  );
}

/** Each user's own openrouteservice key, and what is left on it. */
@Injectable()
export class RoutingServiceService {
  private readonly cipher: AiCredentialCipher;

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: RoutingServiceClient,
    config: ConfigService<ApiEnvSchemaType, true>,
  ) {
    this.cipher = new AiCredentialCipher(
      config.get('HASH_PEPPER'),
      'openathlete/routing-credentials',
    );
  }

  async status(userId: number): Promise<RoutingServiceStatusDto> {
    return this.present(await this.find(userId));
  }

  async save(userId: number, apiKey: string): Promise<RoutingServiceStatusDto> {
    const checks = await this.client.check(apiKey);
    this.assertAnswered(checks);
    if (this.isRejected(checks)) {
      throw new BadRequestException(ROUTING_ERROR.keyRejected);
    }
    const data = {
      encryptedApiKey: this.cipher.encrypt(apiKey),
      apiKeyHint: apiKeyHint(apiKey),
      quotas: mergeQuotas([], checks),
      checkedAt: new Date(),
      rejectedAt: null,
    };
    return this.present(
      await this.prisma.routingCredential.upsert({
        where: { userId },
        create: { ...data, userId },
        update: data,
      }),
    );
  }

  /** Asks the service again what is left. */
  async refresh(userId: number): Promise<RoutingServiceStatusDto> {
    const credential = await this.find(userId);
    if (!credential) return DISCONNECTED;
    const checks = await this.client.check(
      this.cipher.decrypt(credential.encryptedApiKey),
    );
    this.assertAnswered(checks);
    // The key may have been replaced or removed while the service answered
    await this.prisma.routingCredential.updateMany({
      where: { userId, encryptedApiKey: credential.encryptedApiKey },
      data: this.isRejected(checks)
        ? { rejectedAt: new Date() }
        : {
            quotas: mergeQuotas(this.quotasOf(credential), checks),
            checkedAt: new Date(),
            rejectedAt: null,
          },
    });
    return this.status(userId);
  }

  async remove(userId: number): Promise<RoutingServiceStatusDto> {
    await this.prisma.routingCredential.deleteMany({ where: { userId } });
    return DISCONNECTED;
  }

  /** The key everything that plans a route runs on; refuses without one. */
  async requireKey(userId: number): Promise<string> {
    const credential = await this.find(userId);
    if (!credential || credential.rejectedAt) {
      throw new ForbiddenException(ROUTING_ERROR.keyRequired);
    }
    return this.cipher.decrypt(credential.encryptedApiKey);
  }

  private find(userId: number) {
    return this.prisma.routingCredential.findUnique({ where: { userId } });
  }

  /** Routes are what the key is for: their answer decides. */
  private directions(checks: RoutingCheck[]) {
    return checks.find((check) => check.use === 'directions')?.outcome;
  }

  private isRejected(checks: RoutingCheck[]) {
    return this.directions(checks) === 'rejected';
  }

  private assertAnswered(checks: RoutingCheck[]) {
    if (this.directions(checks) === 'unavailable') {
      throw new ServiceUnavailableException(ROUTING_ERROR.unavailable);
    }
  }

  private quotasOf(credential: RoutingCredential): RoutingQuota[] {
    const parsed = routingQuotaSchema.array().safeParse(credential.quotas);
    return parsed.success ? parsed.data : [];
  }

  private present(
    credential: RoutingCredential | null,
  ): RoutingServiceStatusDto {
    if (!credential) return DISCONNECTED;
    return {
      state: credential.rejectedAt ? 'key_rejected' : 'connected',
      keyHint: credential.apiKeyHint,
      quotas: currentQuotas(this.quotasOf(credential), new Date()),
      checkedAt: credential.checkedAt.toISOString(),
    };
  }
}
