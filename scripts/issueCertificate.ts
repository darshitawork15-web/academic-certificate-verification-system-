import { network } from "hardhat";
import { ethers } from "ethers";

const { ethers: hardhatEthers } = await network.create("sepolia");

const [signer] = await hardhatEthers.getSigners();

const contractAddress =
  "0x0561b0EA93B6E3De74c2FAdB52A294D8c27b215C";

const abi = [
  "function institution() view returns (address)",
  "function issueCertificate(string, bytes32)",
];

const certificateId = "CERT-REAL-001";

const certificateHash =
  "0x9b5eee278d5245f2aab6cea4a653c8481a69c03af0a0fcd170cd9b08675868f4";

const contract = new hardhatEthers.Contract(
  contractAddress,
  abi,
  signer
);

const wallet = await signer.getAddress();
const authorised = await contract.institution();

console.log("Connected wallet:", wallet);
console.log("Authorised wallet:", authorised);

if (wallet.toLowerCase() !== authorised.toLowerCase()) {
  throw new Error("This wallet is not authorised to issue certificates.");
}

const tx = await contract.issueCertificate(
  certificateId,
  certificateHash
);

console.log("Transaction submitted:", tx.hash);

await tx.wait();

console.log("Certificate issued successfully!");
console.log("Certificate ID:", certificateId);
console.log("Certificate Hash:", certificateHash);
console.log("Transaction Hash:", tx.hash);