import { Router } from 'express';
import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const answerSchema = new Schema({ tableId: Schema.Types.ObjectId, questionIndex: Number, choice: Number, correct: Boolean, answeredAt: Date }, { _id: false });
const gameSchema = new Schema({
  restaurantId: { type: Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true },
  fromTableId: { type: Schema.Types.ObjectId, ref: 'Table', required: true },
  toTableId: { type: Schema.Types.ObjectId, ref: 'Table', required: true },
  game: { type: String, enum: ['quick-trivia'], default: 'quick-trivia' },
  status: { type: String, enum: ['pending', 'active', 'declined', 'completed'], default: 'pending' },
  questionIndex: { type: Number, default: 0 },
  scores: { from: { type: Number, default: 0 }, to: { type: Number, default: 0 } },
  answers: [answerSchema],
}, { timestamps: true });
const GameInvite = model('GameInvite', gameSchema);

const questions = [
  { prompt: 'Which city is known as the Pink City of India?', choices: ['Jaipur', 'Jodhpur', 'Udaipur', 'Bikaner'], answer: 0 },
  { prompt: 'Which spice is traditionally used in a classic tiramisu?', choices: ['Cardamom', 'Cinnamon', 'Nutmeg', 'No spice'], answer: 3 },
  { prompt: 'How many sides does a hexagon have?', choices: ['Five', 'Six', 'Seven', 'Eight'], answer: 1 },
  { prompt: 'Which fruit is dried to make a raisin?', choices: ['Plum', 'Grape', 'Fig', 'Date'], answer: 1 },
  { prompt: 'What is the main ingredient in hummus?', choices: ['Lentils', 'Chickpeas', 'Peas', 'White beans'], answer: 1 },
];
const router = Router();
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const room = (id) => `table:${id}`;

router.post('/tables/:code/games/invites', asyncRoute(async (req, res) => {
  const Table = mongoose.model('Table');
  const from = await Table.findOne({ publicCode: req.params.code }).lean();
  const targetCode = String(req.body.targetCode || '');
  const to = await Table.findOne({ publicCode: targetCode, restaurantId: from?.restaurantId }).lean();
  if (!from) return res.status(404).json({ error: 'Your table QR code is not valid.' });
  if (!to || String(to._id) === String(from._id)) return res.status(400).json({ error: 'Enter a different table code from this restaurant.' });
  const session = await GameInvite.create({ restaurantId: from.restaurantId, fromTableId: from._id, toTableId: to._id, game: 'quick-trivia' });
  const invite = { id: session.id, game: session.game, status: session.status, fromLabel: from.label, toLabel: to.label };
  req.app.get('io').to(room(to._id)).emit('game:invite', invite);
  req.app.get('io').to(room(from._id)).emit('game:invite:sent', invite);
  return res.status(201).json({ invite });
}));

router.post('/tables/:code/games/:sessionId/respond', asyncRoute(async (req, res) => {
  const Table = mongoose.model('Table');
  const table = await Table.findOne({ publicCode: req.params.code }).lean();
  if (!table) return res.status(404).json({ error: 'Your table QR code is not valid.' });
  const status = req.body.accept ? 'active' : 'declined';
  const session = await GameInvite.findOneAndUpdate({ _id: req.params.sessionId, restaurantId: table.restaurantId, toTableId: table._id, status: 'pending' }, { status }, { new: true });
  if (!session) return res.status(404).json({ error: 'This game invitation is no longer available.' });
  const update = publicSession(session);
  req.app.get('io').to(room(session.fromTableId)).emit('game:updated', update);
  req.app.get('io').to(room(session.toTableId)).emit('game:updated', update);
  return res.json({ session: update });
}));

router.get('/tables/:code/games/:sessionId', asyncRoute(async (req, res) => {
  const Table = mongoose.model('Table');
  const table = await Table.findOne({ publicCode: req.params.code }).lean();
  if (!table) return res.status(404).json({ error: 'Your table QR code is not valid.' });
  const session = await GameInvite.findOne({ _id: req.params.sessionId, restaurantId: table.restaurantId, $or: [{ fromTableId: table._id }, { toTableId: table._id }] });
  if (!session) return res.status(404).json({ error: 'Game not found for this table.' });
  return res.json({ session: publicSession(session) });
}));

router.post('/tables/:code/games/:sessionId/answer', asyncRoute(async (req, res) => {
  const Table = mongoose.model('Table');
  const table = await Table.findOne({ publicCode: req.params.code }).lean();
  if (!table) return res.status(404).json({ error: 'Your table QR code is not valid.' });
  const session = await GameInvite.findOne({ _id: req.params.sessionId, restaurantId: table.restaurantId, status: 'active', $or: [{ fromTableId: table._id }, { toTableId: table._id }] });
  if (!session) return res.status(404).json({ error: 'Active game not found for this table.' });
  const choice = Number(req.body.choice);
  const question = questions[session.questionIndex];
  if (!question || !Number.isInteger(choice) || choice < 0 || choice >= question.choices.length) return res.status(400).json({ error: 'Choose one of the displayed answers.' });
  const alreadyAnswered = session.answers.some((answer) => String(answer.tableId) === String(table._id) && answer.questionIndex === session.questionIndex);
  if (alreadyAnswered) return res.status(409).json({ error: 'Your table has already answered this question.' });
  const correct = choice === question.answer;
  session.answers.push({ tableId: table._id, questionIndex: session.questionIndex, choice, correct, answeredAt: new Date() });
  if (correct) {
    if (String(table._id) === String(session.fromTableId)) session.scores.from += 1;
    else session.scores.to += 1;
  }
  const bothAnswered = [session.fromTableId, session.toTableId].every((id) => session.answers.some((answer) => String(answer.tableId) === String(id) && answer.questionIndex === session.questionIndex));
  if (bothAnswered) {
    session.questionIndex += 1;
    if (session.questionIndex >= questions.length) session.status = 'completed';
  }
  await session.save();
  const update = publicSession(session);
  req.app.get('io').to(room(session.fromTableId)).emit('game:updated', update);
  req.app.get('io').to(room(session.toTableId)).emit('game:updated', update);
  return res.json({ correct, session: update });
}));

function publicSession(session) {
  const question = session.status === 'active' && questions[session.questionIndex] ? {
    prompt: questions[session.questionIndex].prompt,
    choices: questions[session.questionIndex].choices,
  } : null;
  return {
    id: session.id,
    game: session.game,
    status: session.status,
    fromTableId: String(session.fromTableId),
    toTableId: String(session.toTableId),
    questionIndex: session.questionIndex,
    questionCount: questions.length,
    question,
    scores: session.scores,
  };
}

export default router;