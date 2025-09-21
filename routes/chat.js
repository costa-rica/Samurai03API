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

	const newMessage = await Message.create({
		conversationId: conversationId,
		content: responseMessage,
		role: "samurai",
	});

	const conversationMessagesArray = await Message.findAll({
		where: { conversationId },
		attributes: ["role", "content"],
	});

	const endpointResponse = {
		message: "Response received",
		conversationId,
		messageHistoryArray: conversationMessagesArray,
	};

	const destPath = path.join(targetDir, "response.txt");
	fs.writeFileSync(destPath, responseMessage);
	return res.json(endpointResponse);
});

// POST /chat/langflow --> sends chat to Langflow
router.post("/langflow", authenticateToken, async (req, res) => {
	let { conversationId, userMessage } = req.body;

	console.log("- in POST /chat/langflow");

	// console.log(JSON.stringify(req.body, null, 2));
	const user = req.user;
	let contractUserConversation;
	conversationId = await getConversationId(conversationId, user);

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
	// console.log(JSON.stringify(userContextDataFilesArrayJson, null, 2));

	// Pull messages in a stable order and as plain objects
	const messagesRaw = await Message.findAll({
		where: { conversationId },
		attributes: ["role", "content"],
		order: [["createdAt", "ASC"]],
		raw: true,
	});

	// Helper: make any content safe for HTTP/JSON transport
	function encodeBase64(str) {
		return Buffer.from(String(str ?? ""), "utf8").toString("base64");
	}

	// // Optional: a lightweight normalization for the plain text version
	// function normalizeNewlines(str) {
	//   return String(str ?? "")
	//     .replace(/\r\n/g, "\n") // unify line endings
	//     .replace(/\u0000/g, ""); // strip any stray nulls
	// }

	// Build a transport-safe history
	const userMessageHistoryForLangflow = messagesRaw.map((m) => ({
		role: m.role,
		// add a fully safe, lossless channel + a flag your webhook can key on
		content: encodeBase64(m.content),
		encoding: "base64",
	}));

	const bodyForLangflow = {
		conversationId,
		userMessageHistory: userMessageHistoryForLangflow,
		userContext: userContextDataFilesArrayJson,
		input_type: "chat",
		output_type: "chat",
	};
	// const conversationMessagesArray = await Message.findAll({
	//   where: { conversationId },
	//   attributes: ["role", "content"],
	// });

	// const bodyForLangflow = {
	//   conversationId,
	//   userMessageHistory: conversationMessagesArray,
	//   userContext: userContextDataFilesArrayJson,
	//   // userContext: "The user sleeps on average 5 hours a day.",
	// };

	// console.log("----- Begin data for Langflow -----");
	// console.log(JSON.stringify(bodyForLangflow, null, 2));
	// console.log("----- End data for Langflow -----");

	// Send fetch request to Langflow webhook
	const response = await fetch(`${process.env.URL_LANGFLOW_WEBHOOK}`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify(bodyForLangflow),
	});

	const data = await response.json();
	console.log(data);

	const userMessageHistoryForResponse = await Message.findAll({
		where: { conversationId },
		attributes: ["role", "content"],
	});

	const endpointResponse = {
		message: "Response received",
		conversationId,
		messageHistoryArray: userMessageHistoryForResponse,
		data,
	};

	// console.log(JSON.stringify(endpointResponse, null, 2));
	return res.json(endpointResponse);
});

// GET /chat/conversation/:conversationId
router.get(
	"/conversation/:conversationId",
	authenticateToken,
	async (req, res) => {
		const { conversationId } = req.params;
		const user = req.user;
		const conversationMessagesArray = await Message.findAll({
			where: { conversationId },
			attributes: ["role", "content"],
		});
		return res.json({ messageHistoryArray: conversationMessagesArray });
	}
);

module.exports = router;
