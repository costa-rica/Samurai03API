var express = require("express");
var router = express.Router();
const { getConversationId } = require("../modules/chat");
const { authenticateToken } = require("../modules/userAuthentication");
const fs = require("fs");
const path = require("path");
const {
  Conversation,
  ContractUserConversation,
  Message,
  UserData,
} = require("samurai03db");
const Papa = require("papaparse");

/* GET users listing. */
router.get("/test", function (req, res, next) {
  res.send("respond with a resource");
});

// POST /chat/receive-response - Receive response from Langflow
router.post("/receive-response", async (req, res) => {
  const { responseMessage, conversationId } = req.body;

  console.log("- in POST /receive-response");
  console.log(JSON.stringify(req.body, null, 2));
  // console.log("responseMessage: ", responseMessage);
  // console.log("sessionId: ", sessionId);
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

// POST /chat/langflow --> sends chat to Langflow
router.post("/langflow", authenticateToken, async (req, res) => {
  let { conversationId, userMessage } = req.body;

  console.log("- in POST /chat/langflow");

  console.log(JSON.stringify(req.body, null, 2));
  const user = req.user;
  let contractUserConversation;
  conversationId = await getConversationId(conversationId, user);
  // if (!conversationId) {
  //   const newConversation = await Conversation.create({
  //     userId: user.id,
  //   });
  //   contractUserConversation = await ContractUserConversation.create({
  //     conversationId: newConversation.id,
  //     userId: user.id,
  //   });
  //   conversationId = newConversation.id;
  // } else {
  //   contractUserConversation = await ContractUserConversation.findOne({
  //     where: { conversationId },
  //   });
  // }

  const message = await Message.create({
    conversationId: conversationId,
    content: userMessage,
    role: "user",
  });

  // create context list user files
  const userContextDataFilesArray = await UserData.findAll({
    where: { userId: user.id },
  });

  // create a json array object that reads each of the csv files into a different element
  const userContextDataFilesArrayJson = userContextDataFilesArray.map(
    (file) => {
      const filePath = path.join(file.pathToFile);
      const fileContent = fs.readFileSync(filePath, "utf8");

      // Parse CSV into JSON
      const parsed = Papa.parse(fileContent, {
        header: true, // use first row as keys
        skipEmptyLines: true,
      });

      return {
        description: file.filename.split(".")[0],
        data: parsed.data, // <-- this is now an array of JSON rows
      };
    }
  );
  console.log(JSON.stringify(userContextDataFilesArrayJson, null, 2));
  // const userContextDataFilesArrayJson = userContextDataFilesArray.map(
  //   (file) => {
  //     const filePath = path.join(file.pathToFile);
  //     const fileContent = fs.readFileSync(filePath, "utf8");
  //     // console.log(fileContent);
  //     return {
  //       "description of user data content": file.filename.split(".")[0],
  //       content: fileContent,
  //     };
  //   }
  // );

  // console.log(JSON.stringify(userContextDataFilesArrayJson, null, 2));

  const conversationMessagesArray = await Message.findAll({
    where: { conversationId },
    attributes: ["role", "content"],
  });

  const bodyForLangflow = {
    conversationId,
    userMessageHistory: conversationMessagesArray,
    userContext: userContextDataFilesArrayJson,
    // userContext: "The user sleeps on average 5 hours a day.",
  };

  console.log(JSON.stringify(bodyForLangflow, null, 2));

  // Send fetch request to Langflow http://localhost:7860/api/v1/webhook/5c521780-c453-4f00-82f7-7b86e0641288
  const response = await fetch(
    // "http://localhost:7860/api/v1/webhook/5c521780-c453-4f00-82f7-7b86e0641288",
    `${process.env.URL_LANGFLOW_WEBHOOK}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(bodyForLangflow),
    }
  );

  const data = await response.json();
  console.log(data);

  const endpointResponse = {
    message: "Response received",
    conversationId,
    messageHistoryArray: conversationMessagesArray,
    data,
  };

  console.log(JSON.stringify(endpointResponse, null, 2));
  return res.json(endpointResponse);
});

module.exports = router;
