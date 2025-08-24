var express = require("express");
var router = express.Router();
const { getRagContext } = require("../modules/chat");
const fs = require("fs");
const path = require("path");

/* GET users listing. */
router.get("/test", function (req, res, next) {
  res.send("respond with a resource");
});

// import Anthropic from "@anthropic-ai/sdk";
const Anthropic = require("@anthropic-ai/sdk");
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// POST /chat - Chat with Claude
router.post("/", async (req, res) => {
  const { sessionId, userMessage, messageHistoryArray } = req.body;

  console.log("- in POST /chat");
  console.log("sessionId: ", sessionId);

  let historyForClaudeArray = [];

  if (sessionId === 1) {
    // First turn: inject RAG context instead of raw user message
    const ragContext = await getRagContext(userMessage, 50);
    const newContent = `Here is some relevant context:\n${ragContext}\n\nQuestion: ${userMessage}`;

    console.log("------ ragContext ------");

    console.log(JSON.stringify(ragContext, null, 2));
    console.log("-----------------------");

    historyForClaudeArray.push({ role: "user", content: newContent });

    // Append to the site-visible history with the display text preserved
    messageHistoryArray.push({
      id: sessionId,
      role: "user",
      content: newContent,
      messageBoxContent: userMessage,
    });
  } else {
    // Later turns: start from prior history...
    historyForClaudeArray = messageHistoryArray.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    // ...and APPEND the new user turn to BOTH histories
    historyForClaudeArray.push({
      role: "user",
      content: userMessage,
    });

    messageHistoryArray.push({
      id: sessionId,
      role: "user",
      content: userMessage,
      messageBoxContent: userMessage,
    });
  }

  console.log(" ----------- history for Claude ----------- ");
  console.log(JSON.stringify(historyForClaudeArray, null, 2));
  console.log("-----------------------");

  // Call Claude with complete history (including this new user turn)
  const completion = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1024,
    messages: historyForClaudeArray,
  });

  if (!completion?.content?.[0]?.text) {
    console.log("No response from Claude");
    return res.json({ history: messageHistoryArray });
  }

  // Append Claude's reply with the next id
  const messageFromClaude = {
    id: sessionId + 1,
    role: "assistant",
    content: completion.content[0].text,
    messageBoxContent: completion.content[0].text,
  };

  const newMessageHistoryArrayAssistant = [
    ...messageHistoryArray,
    messageFromClaude,
  ];
  return res.json({ history: newMessageHistoryArrayAssistant });
});

// GET /request-available-models - List available Anthropic models
router.get("/request-available-models", async (req, res) => {
  try {
    const modelsResponse = await anthropic.models.list();
    res.json({ models: modelsResponse.data });
  } catch (err) {
    res
      .status(500)
      .json({ error: "Failed to fetch models", details: err.message });
  }
});

router.post("/receive-response", async (req, res) => {
  const { responseMessage } = req.body;

  console.log("- in POST /receive-response");
  console.log("responseMessage: ", responseMessage);
  // write responseMessage to a text file in the PATH_TO_PROJECT_RESOURCES directory
  const targetDir = process.env.PATH_TO_PROJECT_RESOURCES;
  if (!targetDir) {
    return res.status(500).json({
      ok: false,
      error: "PATH_TO_PROJECT_RESOURCES env var is not set.",
    });
  }
  const destPath = path.join(targetDir, "response.txt");
  fs.writeFileSync(destPath, responseMessage);
  return res.json({ message: "Response received" });
});

module.exports = router;
