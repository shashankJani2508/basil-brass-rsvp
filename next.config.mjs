/** @type {import('next').NextConfig} */
const nextConfig = {
  // These Node-only libraries must not be bundled for the serverless functions.
  serverExternalPackages: ['imapflow', 'mailparser', 'nodemailer', 'exceljs'],
};

export default nextConfig;
