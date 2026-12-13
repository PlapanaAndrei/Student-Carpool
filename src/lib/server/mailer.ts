import nodemailer from 'nodemailer';
import { env } from '$env/dynamic/private';

export interface MailDeliveryResult {
	mode: 'smtp' | 'console';
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

let cachedTransporter: nodemailer.Transporter | null = null;
let cachedTransporterKey = '';

function getSmtpTransporter(): nodemailer.Transporter | null {
	if (!env.SMTP_HOST) return null;
	const port = Number(env.SMTP_PORT || 587);
	const key = `${env.SMTP_HOST}:${port}:${env.SMTP_USER ?? ''}:${env.SMTP_PASS ?? ''}`;
	if (cachedTransporter && cachedTransporterKey === key) {
		return cachedTransporter;
	}
	cachedTransporter?.close();
	cachedTransporter = nodemailer.createTransport({
		pool: true,
		maxConnections: 5,
		host: env.SMTP_HOST,
		port,
		secure: port === 465,
		auth:
			env.SMTP_USER && env.SMTP_PASS
				? { user: env.SMTP_USER, pass: env.SMTP_PASS }
				: undefined
	});
	cachedTransporterKey = key;
	return cachedTransporter;
}

async function sendMail(params: {
	to: string;
	subject: string;
	text: string;
	html: string;
}): Promise<MailDeliveryResult> {
	const transporter = getSmtpTransporter();
	if (transporter) {
		await transporter.sendMail({
			from: env.SMTP_FROM || 'StudentCarpool <no-reply@studentcarpool.ro>',
			to: params.to,
			subject: params.subject,
			text: params.text,
			html: params.html
		});

		return { mode: 'smtp' };
	}

	// Development fallback when SMTP_HOST is not configured
	console.info(`\n[StudentCarpool Mail -> ${params.to}]\nSubject: ${params.subject}\n${params.text}\n`);
	return { mode: 'console' };
}

export async function sendVerificationEmail(to: string, name: string, verifyUrl: string) {
	const safeName = escapeHtml(name);
	const safeUrl = escapeHtml(verifyUrl);
	return sendMail({
		to,
		subject: 'Confirmă adresa ta instituțională — StudentCarpool',
		text: `Salut ${name},\n\nConfirmă-ți adresa de e-mail instituțională accesând link-ul de mai jos (valabil 30 de minute):\n${verifyUrl}\n\nDacă nu ai creat acest cont, poți ignora mesajul.`,
		html: `<p>Salut <strong>${safeName}</strong>,</p><p>Confirmă-ți adresa de e-mail instituțională accesând link-ul de mai jos (valabil 30 de minute):</p><p><a href="${safeUrl}">${safeUrl}</a></p>`
	});
}

export async function sendPasswordResetEmail(to: string, name: string, resetUrl: string) {
	const safeName = escapeHtml(name);
	const safeUrl = escapeHtml(resetUrl);
	return sendMail({
		to,
		subject: 'Resetare parolă — StudentCarpool',
		text: `Salut ${name},\n\nAi solicitat resetarea parolei contului tău StudentCarpool. Accesează link-ul de mai jos (valabil 30 de minute, o singură utilizare):\n${resetUrl}\n\nDacă nu ai solicitat această acțiune, ignoră mesajul.`,
		html: `<p>Salut <strong>${safeName}</strong>,</p><p>Ai solicitat resetarea parolei contului tău StudentCarpool. Accesează link-ul de mai jos (valabil 30 de minute):</p><p><a href="${safeUrl}">${safeUrl}</a></p>`
	});
}

export async function sendMagicLinkEmail(to: string, name: string, magicUrl: string) {
	const safeName = escapeHtml(name);
	const safeUrl = escapeHtml(magicUrl);
	return sendMail({
		to,
		subject: 'Link de conectare rapidă — StudentCarpool',
		text: `Salut ${name},\n\nFolosește link-ul de mai jos pentru a te conecta fără parolă în StudentCarpool (valabil 15 minute, o singură utilizare):\n${magicUrl}\n\nDacă nu ai solicitat acest link, ignoră mesajul.`,
		html: `<p>Salut <strong>${safeName}</strong>,</p><p>Folosește link-ul de mai jos pentru a te conecta fără parolă în StudentCarpool (valabil 15 minute):</p><p><a href="${safeUrl}">${safeUrl}</a></p>`
	});
}

export async function sendNotificationAlertEmail(params: {
	to: string;
	name: string;
	title: string;
	body: string;
	actionUrl?: string;
}) {
	const baseUrl = env.ORIGIN || env.APP_ORIGIN || 'http://localhost:5173';
	const fullUrl = params.actionUrl
		? params.actionUrl.startsWith('http://') || params.actionUrl.startsWith('https://')
			? params.actionUrl
			: `${baseUrl.replace(/\/$/, '')}${params.actionUrl.startsWith('/') ? params.actionUrl : `/${params.actionUrl}`}`
		: baseUrl;

	const safeName = escapeHtml(params.name);
	const safeBody = escapeHtml(params.body);
	const safeUrl = escapeHtml(fullUrl);

	return sendMail({
		to: params.to,
		subject: `${params.title} — StudentCarpool`,
		text: `Hi ${params.name},\n\n${params.body}\n\nOpen StudentCarpool: ${fullUrl}`,
		html: `<p>Hi <strong>${safeName}</strong>,</p><p>${safeBody}</p><p><a href="${safeUrl}">Open StudentCarpool</a></p>`
	});
}
