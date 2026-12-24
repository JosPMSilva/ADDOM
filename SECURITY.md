# Security Policy

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability.

Use GitHub's private vulnerability reporting flow for this repository:

1. Open the repository's **Security** tab.
2. Select **Advisories**.
3. Select **Report a vulnerability**.

Include the affected version, platform, reproduction steps, impact, and any
suggested mitigation. Avoid including real credentials, private project data,
or other sensitive information in the report.

## Scope

Security reports are welcome for the ADDOM desktop application, its packaged
runtime, provider integrations, local credential handling, filesystem and
process boundaries, update flow, and bundled browser tooling.

Third-party provider outages, provider-side account issues, and vulnerabilities
in upstream dependencies should be reported to the responsible upstream project
unless ADDOM's integration makes the issue independently exploitable.

## Command permissions and private data

ADDOM's file tools refuse access to its private application data. Shell commands
that name its data folder require approval each time in Ask and Autonomy;
Full access allows them automatically. Recognized shell access to the saved-key
vault is refused in every mode. Resolved paths, including links, are checked.

These checks are not operating-system isolation. A script can construct a path
at runtime or open files through code that the command classifier cannot inspect.
Once a command runs, it has the operating-system permissions of the user running
ADDOM. This includes access to local settings, logs and account data. Credential
encryption at rest does not protect against code running as that same user.

Review commands and scripts before allowing them, and use a separate OS account
or an OS sandbox when executing untrusted code. OS-level isolation for ADDOM's
commands is planned for a later release; it is not provided by the current
command approval system.
