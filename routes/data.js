var express = require("express");
var router = express.Router();
const { User, UserData } = require("samurai03db");
const { authenticateToken } = require("../modules/userAuthentication");
const { createUserDataDirectory } = require("../modules/data");

const multer = require("multer");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");

const upload = multer({ storage: multer.memoryStorage() });

function uniquePathInDir(dir, filename) {
  const { name, ext } = path.parse(filename);
  let candidate = path.join(dir, `${name}${ext}`);
  let i = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${name}_${i}${ext}`);
    i += 1;
  }
  return candidate;
}

// POST /data/receive-user-data
// Expects multipart/form-data with a single file field named "file"
router.post(
  "/receive-user-data",
  authenticateToken,
  upload.single("file"),
  async (req, res) => {
    try {
      console.log("- in POST /data/receive-user-data");

      // Basic validation
      if (!req.file) {
        return res
          .status(400)
          .json({ ok: false, error: "Missing file. Use field name 'file'." });
      }

      const user = req.user; // populated by authenticateToken; user.id is our PK
      if (!user?.id) {
        return res
          .status(401)
          .json({ ok: false, error: "Unauthenticated or invalid token." });
      }

      // Ensure the destination directory for this user exists
      const { ok, destPath, error } = await createUserDataDirectory(user);
      if (!ok) {
        return res.status(500).json({ ok: false, error: error || destPath });
      }

      // Choose a non-colliding path and write the file from memory to disk
      const originalName = req.file.originalname || "upload";
      const absSavePath = uniquePathInDir(destPath, originalName);

      await fsp.writeFile(absSavePath, req.file.buffer);

      // Persist a record of this upload
      const created = await UserData.create({
        userId: String(user.id),
        pathToFile: absSavePath, // you can store a relative path if you prefer
        filename: path.basename(absSavePath),
      });

      return res.status(201).json({
        ok: true,
        message: "File uploaded and recorded.",
        file: {
          originalName,
          savedAs: path.basename(absSavePath),
          absolutePath: absSavePath,
          size: req.file.size,
          mimeType: req.file.mimetype,
        },
        record: created, // Sequelize instance JSON (id, userId, pathToFile, filename, timestamps)
      });
    } catch (err) {
      console.error(err);
      return res
        .status(500)
        .json({ ok: false, error: "Internal server error." });
    }
  }
);

// // POST /data/receive-user-data
// router.post("/receive-user-data", authenticateToken, async (req, res) => {
//   console.log("- in POST /data/receive-user-data");

//   const user = req.user;
//   // user.id is the userId

//   const { ok, destPath } = await createUserDataDirectory(user);

//   if (!ok) {
//     return res.status(500).json({ ok: false, error: destPath });
//   }

//   return res.json({ ok: true, user, destPath });
// });

// GET /data/user-data-files-list
router.get("/user-data-files-list/", authenticateToken, async (req, res) => {
  console.log(`- in GET /data/user-data-files-list`);

  try {
    const user = req.user;
    const { ok, destPath, error } = await createUserDataDirectory(user);
    if (!ok) {
      return res.status(500).json({ result: false, message: error });
    }

    // Read files in the backup directory
    const files = await fs.promises.readdir(destPath);

    // Filter only .csv files
    const csvFiles = files.filter((file) => !file.endsWith(".DS_Store"));
    // const csvFiles = files;

    // console.log(`Found ${zipFiles.length} backup files.`);

    res.json({ result: true, files: csvFiles });
  } catch (error) {
    console.error("Error retrieving backup list:", error);
    res.status(500).json({
      result: false,
      message: "Internal server error",
      error: error.message,
    });
  }
});

// DELETE /data/user-data/:filename
router.delete("/user-data/:filename", authenticateToken, async (req, res) => {
  console.log(`- in DELETE /data/user-data/${req.params.filename}`);

  try {
    const { filename } = req.params;
    const user = req.user;
    const { ok, destPath, error } = await createUserDataDirectory(user);

    if (!ok) {
      return res.status(500).json({ result: false, message: error });
    }

    const filePath = path.join(destPath, filename);

    // Check if file exists
    if (!fs.existsSync(filePath)) {
      return res
        .status(404)
        .json({ result: false, message: "File not found." });
    }

    // Delete the file
    await fs.promises.unlink(filePath);
    console.log(`Deleted file: ${filePath}`);

    // Delete the record from the database
    await UserData.destroy({ where: { filename, userId: user.id } });

    res.json({ result: true, message: "File deleted successfully." });
  } catch (error) {
    console.error("Error deleting file:", error);
    res.status(500).json({
      result: false,
      message: "Internal server error",
      error: error.message,
    });
  }
});

// GET /data/user-data/:userId - Get user data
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
