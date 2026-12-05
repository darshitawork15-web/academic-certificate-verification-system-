require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const { ethers } = require("ethers");

const Certificate = require("./models/Certificate");
const contractConfig = require("../shared/contractConfig.json");

const app = express();

app.use(cors());
app.use(express.json());

const provider = new ethers.JsonRpcProvider(
    "https://ethereum-sepolia-rpc.publicnode.com"
);

const contract = new ethers.Contract(
    contractConfig.address,
    contractConfig.abi,
    provider
);
const signer = process.env.ADMIN_PRIVATE_KEY
    ? new ethers.Wallet(process.env.ADMIN_PRIVATE_KEY, provider)
    : null;
const writeContract = signer ? contract.connect(signer) : null;

mongoose.connect("mongodb://127.0.0.1:27017/certificateDB")
    .then(() => console.log("MongoDB connected successfully"))
    .catch(error => console.log("MongoDB connection error:", error));

app.get("/", (req, res) => {
    res.send("Certificate Verification Backend is running!");
});

app.get("/certificates", async (req, res) => {
    try {
        res.json(await Certificate.find());
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post("/certificates", async (req, res) => {
    try {
        if (!writeContract) {
            return res.status(500).json({ error: "ADMIN_PRIVATE_KEY is not set in .env" });
        }
        const b = req.body;
        const certificateId = String(b.certificateId || "").trim();
        const studentName = String(b.studentName || "").trim();
        const course = String(b.course || "").trim();
        if (!certificateId || !studentName || !course) {
            return res.status(400).json({ error: "certificateId, studentName and course are required" });
        }
        const institution = String(b.institution || process.env.INSTITUTION_NAME || "Example Institute of Technology").trim();
        const issueDate = b.issueDate || new Date().toISOString().slice(0, 10);

        const certificateHash = ethers.keccak256(ethers.toUtf8Bytes(
            [certificateId, studentName, course, institution, issueDate,
                b.graduationYear || "", b.documentReference || ""].join("|")
        ));

        if (await Certificate.findOne({ certificateId })) {
            return res.status(409).json({ error: "This Certificate ID is already saved" });
        }
        const onChain = await contract.certificates(certificateId);
        if (onChain.issueDate !== 0n) {
            return res.status(409).json({ error: "This Certificate ID is already on the blockchain" });
        }

        const tx = await writeContract.issueCertificate(certificateId, certificateHash);
        await tx.wait();

        const saved = await new Certificate({
            ...b, certificateId, studentName, course, institution, issueDate,
            certificateHash, status: "Valid"
        }).save();

        res.status(201).json({
            message: "Certificate registered on the blockchain and saved",
            transactionHash: tx.hash,
            certificate: saved
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// REAL BLOCKCHAIN VERIFICATION
app.get("/verify/:certificateId/:hash", async (req, res) => {
    try {
        const { certificateId, hash } = req.params;

        if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) {
            return res.status(400).json({
                valid: false,
                message: "Invalid certificate hash format"
            });
        }

        const valid = await contract.verifyCertificate(
            certificateId,
            hash
        );

        const record = await contract.certificates(certificateId);

        res.json({
            certificateId,
            valid,
            issuer: record.issuer,
            issueDate: record.issueDate.toString(),
            message: valid
                ? "Certificate verified on Sepolia blockchain"
                : "Certificate is invalid or does not match"
        });
    } catch (error) {
        res.status(500).json({
            valid: false,
            message: "Blockchain verification failed",
            error: error.message
        });
    }
});

app.get("/certificates/:certificateId", async (req, res) => {
    try {
        const certificate = await Certificate.findOne({
            certificateId: req.params.certificateId
        });

        if (!certificate) {
            return res.status(404).json({
                message: "Certificate not found",
                valid: false
            });
        }

        res.json({
            message: "Certificate found",
            valid: certificate.status === "Valid",
            certificate
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});


app.get("/certificates/:certificateId/verify", async (req, res) => {
    try {
        const certificateId = req.params.certificateId.trim();
        const certificate = await Certificate.findOne({ certificateId });

        // Details are in this database: compare their fingerprint with the blockchain.
        if (certificate) {
            const valid = await contract.verifyCertificate(
                certificate.certificateId,
                certificate.certificateHash
            );
            return res.json({
                certificateId: certificate.certificateId,
                valid,
                message: valid
                    ? "Certificate verified successfully on blockchain"
                    : "Certificate is not valid on blockchain"
            });
        }

        // Not in this laptop's database: ask the blockchain directly.
        const record = await contract.certificates(certificateId);

        if (record.issueDate === 0n) {
            return res.status(404).json({
                valid: false,
                message: "Certificate not found on the blockchain or in the database"
            });
        }

        res.json({
            certificateId,
            valid: record.isValid,
            issuer: record.issuer,
            issueDate: record.issueDate.toString(),
            certificateHash: record.certificateHash,
            message: "Certificate is registered on the Sepolia blockchain. Student details are not in this database, so only the registration was checked."
        });
    } catch (error) {
        res.status(500).json({
            valid: false,
            message: error.message
        });
    }
});

app.listen(5000, () => {
    console.log("Server running on http://localhost:5000");
    console.log("Sepolia contract:", contractConfig.address);
});
