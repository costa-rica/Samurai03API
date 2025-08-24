var express = require("express");
var router = express.Router();
const { User, UserData } = require("samurai03db");
const { authenticateToken } = require("../modules/userAuthentication");
const { createUserDataDirectory } = require("../modules/data");

const multer = require("multer");
const fs = require("fs");
const path = require("path");

const upload = multer({ storage: multer.memoryStorage() });

// POST /data/receive-user-data
router.post("/receive-user-data", authenticateToken, async (req, res) => {
  console.log("- in POST /data/receive-user-data");

  const user = req.user;
  // user.id is the userId

  const { ok, destPath } = await createUserDataDirectory(user);

  if (!ok) {
    return res.status(500).json({ ok: false, error: destPath });
  }

  return res.json({ ok: true, user, destPath });
});

router.get("/user-data/:userId", async (req, res) => {
  try {
    console.log("- in GET /data/user-data/:userId");
    const { userId } = req.params;
    const user = await User.findByPk(userId);
    if (!user) {
      return res.status(404).json({ ok: false, error: "User not found." });
    }
    // read data from the csv file found in PATH_TO_RAG_CONTEXT_DATA / rag/context_data/daily_sleep_old.csv
    const targetDir = process.env.PATH_TO_PROJECT_RESOURCES;
    if (!targetDir) {
      return res.status(500).json({
        ok: false,
        error: "PATH_TO_RAG_CONTEXT_DATA env var is not set.",
      });
    }
    const destPath = path.join(
      targetDir,
      "rag/context_data/daily_sleep_old.csv"
    );
    // write this to json
    const data = fs.readFileSync(destPath, "utf8");
    const lines = data.split("\n");
    const json = lines.map((line) => {
      const [date, sleepScore, sleepHours] = line.split(",");
      return { date, sleepScore, sleepHours };
    });

    return res.json({ sleep_data: json });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ ok: false, error: "Internal server error." });
  }
});

module.exports = router;
