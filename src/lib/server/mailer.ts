import nodemailer from 'nodemailer';
import { env } from '$env/dynamic/private';

export interface MailDeliveryResult {
	mode: 'smtp' | 'console';
}

async function sendMail(params: {
	to: string;
	subject: string;
	text: string;
	html: string;
}): Promise<MailDeliveryResult> {
	if (env.SMTP_HOST) {
		const port = Number(env.SMTP_PORT || 587);
		const transporter = nodemailer.createTransport({
			host: env.SMTP_HOST,
			port,
			secure: port === 465,
			auth:
				env.SMTP_USER && env.SMTP_PASS
					? { user: env.SMTP_USER, pass: env.SMTP_PASS }
					: undefined
		});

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
	return sendMail({
		to,
		subject: 'Confirmă adresa ta instituțională — StudentCarpool',
		text: `Salut ${name},\n\nConfirmă-ți adresa de e-mail instituțională accesând link-ul de mai jos (valabil 30 de minute):\n${verifyUrl}\n\nDacă nu ai creat acest cont, poți ignora mesajul.`,
		html: `<p>Salut <strong>${name}</strong>,</p><p>Confirmă-ți adresa de e-mail instituțională accesând link-ul de mai jos (valabil 30 de minute):</p><p><a href="${verifyUrl}">${verifyUrl}</a></p>`
	});
}

export async function sendPasswordResetEmail(to: string, name: string, resetUrl: string) {
	return sendMail({
		to,
		subject: 'Resetare parolă — StudentCarpool',
		text: `Salut ${name},\n\nAi solicitat resetarea parolei contului tău StudentCarpool. Accesează link-ul de mai jos (valabil 30 de minute, o singură utilizare):\n${resetUrl}\n\nDacă nu ai solicitat această acțiune, ignoră mesajul.`,
		html: `<p>Salut <strong>${name}</strong>,</p><p>Ai solicitat resetarea parolei contului tău StudentCarpool. Accesează link-ul de mai jos (valabil 30 de minute):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`
	});
}

export async function sendMagicLinkEmail(to: string, name: string, magicUrl: string) {
	return sendMail({
		to,
		subject: 'Link de conectare rapidă — StudentCarpool',
		text: `Salut ${name},\n\nFolosește link-ul de mai jos pentru a te conecta fără parolă în StudentCarpool (valabil 15 minute, o singură utilizare):\n${magicUrl}\n\nDacă nu ai solicitat acest link, ignoră mesajul.`,
		html: `<p>Salut <strong>${name}</strong>,</p><p>Folosește link-ul de mai jos pentru a te conecta fără parolă (valabil 15 minute):</p><p><a href="${magicUrl}">${magicUrl}</a></p>`
	});
}


export async function sendNotificationAlertEmail(params: {
	to: string;
	name: string;
	title: string;
	body: string;
	actionUrl?: string;
}) {
	const baseUrl = env.APP_ORIGIN || 'http://localhost:5173';
	const fullUrl = params.actionUrl
		? params.actionUrl.startsWith('http')
			? params.actionUrl
			: `${baseUrl.replace(/\/$/, '')}${params.actionUrl}`
		: baseUrl;

	return sendMail({
		to: params.to,
		subject: `${params.title} — StudentCarpool`,
		text: `Salut ${params.name},\n\n${params.body}\n\nDeschide aplicația: ${fullUrl}`,
		html: `<p>Salut <strong>${params.name}</strong>,</p><p>${params.body}</p><p><a href="${fullUrl}">Deschide StudentCarpool</a></p>`
	});
}
