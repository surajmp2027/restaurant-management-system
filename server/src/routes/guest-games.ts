import { randomInt } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { GameInvite } from '@prisma/client';
import type { Server as SocketServer } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { enumerationGuard, recordInvalidTableLookup } from '../lib/enumeration-guard.js';
import { isValidObjectId, param } from '../lib/serializers.js';
import { tableRoom } from '../realtime/socket.js';

const gamesTablesLimiter = rateLimit({ windowMs: 60 * 1000, limit: 25, standardHeaders: 'draft-8', legacyHeaders: false });

const questionBanks: Record<string, Array<{ prompt: string; choices: string[]; answer: number }>> = {
  'quick-trivia': [
    { prompt: 'Which city is known as the Pink City of India?', choices: ['Jaipur', 'Jodhpur', 'Udaipur', 'Bikaner'], answer: 0 },
    { prompt: 'Which spice is traditionally used in a classic tiramisu?', choices: ['Cardamom', 'Cinnamon', 'Nutmeg', 'No spice'], answer: 3 },
    { prompt: 'How many sides does a hexagon have?', choices: ['Five', 'Six', 'Seven', 'Eight'], answer: 1 },
    { prompt: 'Which fruit is dried to make a raisin?', choices: ['Plum', 'Grape', 'Fig', 'Date'], answer: 1 },
    { prompt: 'What is the main ingredient in hummus?', choices: ['Lentils', 'Chickpeas', 'Peas', 'White beans'], answer: 1 },
  ],
  'food-trivia': [
    { prompt: 'Which cheese is traditionally used on Neapolitan Margherita pizza?', choices: ['Cheddar', 'Mozzarella', 'Gouda', 'Feta'], answer: 1 },
    { prompt: 'Saffron comes from which part of the crocus flower?', choices: ['Root', 'Petal', 'Stigma', 'Stem'], answer: 2 },
    { prompt: 'Which rice is traditionally used in Hyderabadi biryani?', choices: ['Arborio', 'Jasmine', 'Basmati', 'Sticky rice'], answer: 2 },
    { prompt: 'What gives matcha green tea its vibrant color?', choices: ['Chlorophyll', 'Carotene', 'Turmeric', 'Spirulina'], answer: 0 },
    { prompt: 'Which country is the origin of croissants?', choices: ['France', 'Austria', 'Italy', 'Belgium'], answer: 1 },
  ],
};

const wheelSegments = [
  '10% Off Next Drink',
  'Complimentary Dessert Bite',
  '5% Off Table Bill',
  'Free Masala Chai / Coffee',
  'Bonus Trivia Point',
  'Better Luck Next Spin',
];

const router = Router();

router.post('/tables/:code/games/spin-wheel', asyncRoute(async (req, res) => {
  const table = await prisma.table.findUnique({ where: { publicCode: param(req.params.code) } });
  if (!table) return res.status(404).json({ error: 'Your table QR code is not valid.' });

  const recentSpin = await prisma.gameInvite.findFirst({
    where: {
      restaurantId: table.restaurantId,
      fromTableId: table.id,
      game: 'spin-wheel',
      createdAt: { gte: new Date(Date.now() - 30 * 60 * 1000) },
    },
  });
  if (recentSpin) {
    return res.json({ reward: recentSpin.reward, alreadySpun: true, segments: wheelSegments });
  }

  const reward = wheelSegments[randomInt(0, wheelSegments.length)];
  await prisma.gameInvite.create({
    data: {
      restaurantId: table.restaurantId,
      fromTableId: table.id,
      toTableId: table.id,
      game: 'spin-wheel',
      status: 'completed',
      reward,
      scores: { from: reward === 'Better Luck Next Spin' ? 0 : 1, to: 0 },
      answers: [],
    },
  });
  return res.status(201).json({ reward, alreadySpun: false, segments: wheelSegments });
}));

router.get('/tables/:code/games/leaderboard', asyncRoute(async (req, res) => {
  const table = await prisma.table.findUnique({ where: { publicCode: param(req.params.code) } });
  if (!table) return res.status(404).json({ error: 'Your table QR code is not valid.' });

  const [tables, games] = await Promise.all([
    prisma.table.findMany({ where: { restaurantId: table.restaurantId }, select: { id: true, label: true } }),
    prisma.gameInvite.findMany({
      where: { restaurantId: table.restaurantId, status: 'completed' },
      select: { fromTableId: true, toTableId: true, scores: true },
    }),
  ]);

  const labels = new Map(tables.map((t) => [t.id, t.label]));
  const points = new Map<string, number>();
  for (const g of games) {
    points.set(g.fromTableId, (points.get(g.fromTableId) || 0) + (g.scores.from || 0));
    if (g.toTableId !== g.fromTableId) {
      points.set(g.toTableId, (points.get(g.toTableId) || 0) + (g.scores.to || 0));
    }
  }

  const leaderboard = [...points.entries()]
    .map(([tableId, score]) => ({ tableId, label: labels.get(tableId) || 'Table', score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  return res.json({ leaderboard });
}));

router.get('/tables/:code/games/tables', gamesTablesLimiter, enumerationGuard, asyncRoute(async (req, res) => {
  const table = await prisma.table.findUnique({ where: { publicCode: param(req.params.code) } });
  if (!table) {
    recordInvalidTableLookup(req);
    return res.status(404).json({ error: 'Your table QR code is not valid.' });
  }

  const others = await prisma.table.findMany({
    where: { restaurantId: table.restaurantId, id: { not: table.id } },
    select: { id: true, label: true, floor: true },
    orderBy: { label: 'asc' },
  });
  return res.json({ tables: others });
}));

router.post('/tables/:code/games/invites', asyncRoute(async (req, res) => {
  const from = await prisma.table.findUnique({ where: { publicCode: param(req.params.code) } });
  if (!from) return res.status(404).json({ error: 'Your table QR code is not valid.' });

  const targetCode = String(req.body.targetCode || '').trim();
  const targetTableId = String(req.body.targetTableId || '').trim();
  const targetLabel = String(req.body.targetLabel || '').trim();
  const gameType = req.body.game === 'food-trivia' ? 'food-trivia' : 'quick-trivia';

  let to = null;
  if (targetTableId && isValidObjectId(targetTableId)) {
    to = await prisma.table.findFirst({ where: { id: targetTableId, restaurantId: from.restaurantId } });
  } else if (targetLabel) {
    const allTables = await prisma.table.findMany({ where: { restaurantId: from.restaurantId } });
    to = allTables.find((t) => t.label.toLowerCase() === targetLabel.toLowerCase()) || null;
  } else if (targetCode) {
    to = await prisma.table.findFirst({ where: { publicCode: targetCode, restaurantId: from.restaurantId } });
  }

  if (!to || to.id === from.id) {
    return res.status(400).json({ error: 'Choose a different table number from this restaurant.' });
  }

  const session = await prisma.gameInvite.create({
    data: {
      restaurantId: from.restaurantId,
      fromTableId: from.id,
      toTableId: to.id,
      game: gameType,
      scores: { from: 0, to: 0 },
      answers: [],
    },
  });

  const invite = { id: session.id, game: session.game, status: session.status, fromLabel: from.label, toLabel: to.label };
  const io = req.app.get('io') as SocketServer;
  io.to(tableRoom(to.id)).emit('game:invite', invite);
  io.to(tableRoom(from.id)).emit('game:invite:sent', invite);
  return res.status(201).json({ invite });
}));

router.post('/tables/:code/games/:sessionId/respond', asyncRoute(async (req, res) => {
  const table = await prisma.table.findUnique({ where: { publicCode: param(req.params.code) } });
  if (!table) return res.status(404).json({ error: 'Your table QR code is not valid.' });
  const sessionId = param(req.params.sessionId);
  if (!isValidObjectId(sessionId)) return res.status(404).json({ error: 'This game invitation is no longer available.' });

  const existing = await prisma.gameInvite.findFirst({
    where: { id: sessionId, restaurantId: table.restaurantId, toTableId: table.id, status: 'pending' },
  });
  if (!existing) return res.status(404).json({ error: 'This game invitation is no longer available.' });

  const status = req.body.accept ? 'active' : 'declined';
  const session = await prisma.gameInvite.update({
    where: { id: existing.id },
    data: { status },
  });

  const update = publicSession(session);
  const io = req.app.get('io') as SocketServer;
  io.to(tableRoom(session.fromTableId)).emit('game:updated', update);
  io.to(tableRoom(session.toTableId)).emit('game:updated', update);
  return res.json({ session: update });
}));

router.get('/tables/:code/games/:sessionId', asyncRoute(async (req, res) => {
  const table = await prisma.table.findUnique({ where: { publicCode: param(req.params.code) } });
  if (!table) return res.status(404).json({ error: 'Your table QR code is not valid.' });
  const sessionId = param(req.params.sessionId);
  if (!isValidObjectId(sessionId)) return res.status(404).json({ error: 'Game not found for this table.' });

  const session = await prisma.gameInvite.findFirst({
    where: {
      id: sessionId,
      restaurantId: table.restaurantId,
      OR: [{ fromTableId: table.id }, { toTableId: table.id }],
    },
  });
  if (!session) return res.status(404).json({ error: 'Game not found for this table.' });
  return res.json({ session: publicSession(session) });
}));

router.post('/tables/:code/games/:sessionId/answer', asyncRoute(async (req, res) => {
  const table = await prisma.table.findUnique({ where: { publicCode: param(req.params.code) } });
  if (!table) return res.status(404).json({ error: 'Your table QR code is not valid.' });
  const sessionId = param(req.params.sessionId);
  if (!isValidObjectId(sessionId)) return res.status(404).json({ error: 'Active game not found for this table.' });

  const session = await prisma.gameInvite.findFirst({
    where: {
      id: sessionId,
      restaurantId: table.restaurantId,
      status: 'active',
      OR: [{ fromTableId: table.id }, { toTableId: table.id }],
    },
  });
  if (!session) return res.status(404).json({ error: 'Active game not found for this table.' });

  const questions = questionBanks[session.game] || questionBanks['quick-trivia'];
  const choice = Number(req.body.choice);
  const question = questions[session.questionIndex];
  if (!question || !Number.isInteger(choice) || choice < 0 || choice >= question.choices.length) {
    return res.status(400).json({ error: 'Choose one of the displayed answers.' });
  }

  const alreadyAnswered = session.answers.some(
    (answer) => answer.tableId === table.id && answer.questionIndex === session.questionIndex,
  );
  if (alreadyAnswered) return res.status(409).json({ error: 'Your table has already answered this question.' });

  const correct = choice === question.answer;
  const nextAnswers = [
    ...session.answers,
    { tableId: table.id, questionIndex: session.questionIndex, choice, correct, answeredAt: new Date() },
  ];
  const nextScores = {
    from: session.scores.from + (correct && table.id === session.fromTableId ? 1 : 0),
    to: session.scores.to + (correct && table.id === session.toTableId ? 1 : 0),
  };

  const bothAnswered = [session.fromTableId, session.toTableId].every((id) =>
    nextAnswers.some((answer) => answer.tableId === id && answer.questionIndex === session.questionIndex),
  );
  const nextQuestionIndex = bothAnswered ? session.questionIndex + 1 : session.questionIndex;
  const nextStatus = bothAnswered && nextQuestionIndex >= questions.length ? 'completed' : session.status;

  const updated = await prisma.gameInvite.update({
    where: { id: session.id },
    data: {
      answers: nextAnswers,
      scores: nextScores,
      questionIndex: nextQuestionIndex,
      status: nextStatus,
    },
  });

  const update = publicSession(updated);
  const io = req.app.get('io') as SocketServer;
  io.to(tableRoom(updated.fromTableId)).emit('game:updated', update);
  io.to(tableRoom(updated.toTableId)).emit('game:updated', update);
  return res.json({ correct, session: update });
}));

function publicSession(session: GameInvite) {
  const questions = questionBanks[session.game] || questionBanks['quick-trivia'];
  const question = session.status === 'active' && questions[session.questionIndex]
    ? {
        prompt: questions[session.questionIndex].prompt,
        choices: questions[session.questionIndex].choices,
      }
    : null;
  return {
    id: session.id,
    game: session.game,
    status: session.status,
    fromTableId: session.fromTableId,
    toTableId: session.toTableId,
    questionIndex: session.questionIndex,
    questionCount: questions.length,
    question,
    scores: session.scores,
  };
}

export default router;
