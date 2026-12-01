import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  batchJobsService,
  ShalomRegisterJobInput,
  WhatsAppDeliveryJobInput,
  WhatsAppDispatchNotifyJobInput,
} from '../services/batchJobs.service.js';

export async function jobsRoutes(fastify: FastifyInstance) {
  const startShalomRegister = async (
    request: FastifyRequest<{ Body: ShalomRegisterJobInput }>,
    reply: FastifyReply
  ) => {
    const body = request.body || ({} as ShalomRegisterJobInput);
    if (!Array.isArray(body.orders) || body.orders.length === 0) {
      return reply.code(400).send({ success: false, error: 'No se enviaron pedidos para registrar en Shalom Pro.' });
    }
    const job = await batchJobsService.startShalomRegisterJob(body);
    return reply.code(200).send({ success: true, jobId: job.id, job });
  };

  const startWhatsAppDelivery = async (
    request: FastifyRequest<{ Body: WhatsAppDeliveryJobInput }>,
    reply: FastifyReply
  ) => {
    const body = request.body || ({} as WhatsAppDeliveryJobInput);
    const botCount = Array.isArray(body.botOrders) ? body.botOrders.length : 0;
    const moveCount = Array.isArray(body.otherMoves) ? body.otherMoves.length : 0;
    if (botCount === 0 && moveCount === 0) {
      return reply.code(400).send({ success: false, error: 'No se enviaron acciones de entrega para ejecutar.' });
    }
    const result = await batchJobsService.startWhatsAppDeliveryJob(body);
    if (result.error || !result.job) {
      return reply.code(400).send({ success: false, error: result.error || 'No se pudo iniciar la entrega en el VPS.' });
    }
    return reply.code(200).send({ success: true, jobId: result.job.id, job: result.job });
  };

  const startWhatsAppDispatchNotify = async (
    request: FastifyRequest<{ Body: WhatsAppDispatchNotifyJobInput }>,
    reply: FastifyReply
  ) => {
    const body = request.body || ({} as WhatsAppDispatchNotifyJobInput);
    const result = await batchJobsService.startWhatsAppDispatchNotifyJob(body);
    if (result.error || !result.job) {
      return reply.code(400).send({ success: false, error: result.error || 'No se pudo iniciar el envío de avisos.' });
    }
    return reply.code(200).send({ success: true, jobId: result.job.id, job: result.job });
  };

  const listActiveJobs = async (
    request: FastifyRequest<{ Querystring: { empresaId?: string } }>,
    reply: FastifyReply
  ) => {
    const jobs = batchJobsService.listJobs(request.query?.empresaId);
    return reply.code(200).send({ success: true, jobs });
  };

  const getJobStatus = async (
    request: FastifyRequest<{ Params: { jobId: string } }>,
    reply: FastifyReply
  ) => {
    const job = await batchJobsService.getJob(request.params.jobId);
    if (!job) {
      return reply.code(404).send({ success: false, error: 'Proceso no encontrado o expirado.' });
    }
    return reply.code(200).send({ success: true, job });
  };

  const cancelJob = async (
    request: FastifyRequest<{ Params: { jobId: string } }>,
    reply: FastifyReply
  ) => {
    const ok = batchJobsService.cancelJob(request.params.jobId);
    return reply.code(200).send({ success: ok });
  };

  const skipCooldown = async (
    request: FastifyRequest<{ Params: { jobId: string } }>,
    reply: FastifyReply
  ) => {
    const ok = batchJobsService.skipCooldown(request.params.jobId);
    return reply.code(200).send({ success: ok });
  };

  const dismissJob = async (
    request: FastifyRequest<{ Params: { jobId: string } }>,
    reply: FastifyReply
  ) => {
    const ok = await batchJobsService.dismissJob(request.params.jobId);
    return reply.code(200).send({ success: ok });
  };

  // Rutas con prefijo /api/jobs y directo /jobs
  for (const prefix of ['/api/jobs', '/jobs']) {
    fastify.post(`${prefix}/shalom-register`, startShalomRegister);
    fastify.post(`${prefix}/whatsapp-delivery`, startWhatsAppDelivery);
    fastify.post(`${prefix}/whatsapp-dispatch-notify`, startWhatsAppDispatchNotify);
    fastify.get(`${prefix}/active`, listActiveJobs);
    fastify.get(`${prefix}/:jobId`, getJobStatus);
    fastify.post(`${prefix}/:jobId/cancel`, cancelJob);
    fastify.post(`${prefix}/:jobId/skip-cooldown`, skipCooldown);
    fastify.post(`${prefix}/:jobId/dismiss`, dismissJob);
  }
}
