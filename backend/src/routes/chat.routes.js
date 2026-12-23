const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const ctrl = require('../ai/chatController');
const { createChatLimiter } = require('../middleware/chatLimiter');

const router = express.Router();

const sendSchema = z.object({
  body: z.object({ message: z.string().min(1).max(2000), sessionId: z.string().uuid().nullable().optional() }),
});
const idParamSchema = z.object({ params: z.object({ id: z.string().uuid() }) });

router.use(authenticate);
// Each message can trigger several paid LLM calls, so cap messages per user.
router.post('/', createChatLimiter(), validate(sendSchema), ctrl.sendMessage);
router.get('/sessions', ctrl.listSessions);
router.get('/sessions/:id', validate(idParamSchema), ctrl.getSessionMessages);

module.exports = router;
