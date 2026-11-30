window.COURSE = {
 "short": "InvoiceIQ",
 "key": "invoiceiq-sim-v1",
 "prompt": "$",
 "termTitle": "terminal",
 "where": "aws cli",
 "lab": "sim",
 "handsOn": "Simulator challenge",
 "errRe": "INCIDENT|THREATS_FOUND|403|502|Throttl|DLQ|denied|Denied|error|Error|failed",
 "cats": [["all", "ALL"], ["flow", "FLOW"], ["security", "SECURITY"], ["ai", "AI SAFETY"], ["ops", "OPERATIONS"]],
 "catTitle": { "flow": "THE HAPPY PATH", "security": "SECURITY CONTROLS", "ai": "AI SAFETY & BUSINESS RULES", "ops": "RELIABILITY" },
 "kinds": {
  "cli": ["SHELL", "#16a34a"],
  "aws": ["AWS CLI", "#d97706"],
  "log": ["LOGS", "#0d9488"],
  "conf": ["CONFIG", "#7c3aed"],
  "err": ["FAILURE", "#e11d48"]
 },
 "layers": ["EDGE", "IDENTITY", "INTAKE", "AI CHECKS", "APPROVALS", "OPERATIONS"],
 "levels": [[0, "INTERN"], [150, "AP CLERK"], [400, "AUTOMATION BUILDER"], [800, "CLOUD BUILDER"], [1300, "SECURITY-MINDED ENGINEER"], [2000, "SOLUTIONS ARCHITECT"]]
};
COURSE.errRe = new RegExp(COURSE.errRe);
