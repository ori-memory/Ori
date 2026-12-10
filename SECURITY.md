# ORI security

Contact the maintainers through the project's approved private security reporting route. Include the affected commit, a sanitized description, and expected impact. Do not put credentials, document text, or personal data in public issues.

Production startup requires OIDC and real Gemini configuration. API tokens require a trusted issuer, an API audience and a delegated scope. The data layer scopes queries to the validated subject. Set private persistent storage permissions and place the API and UI behind HTTPS. Minimize access to document backups and provider credentials.

The current security gate and advisory status are recorded in the [security audit](docs/security/SECURITY_AUDIT.md). [Production configuration](docs/deployment/IDENTITY.md)
