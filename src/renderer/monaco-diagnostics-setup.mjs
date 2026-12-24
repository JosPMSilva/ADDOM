export function configureDiagnostics(monacoInstance) {
  try {
    const ts = monacoInstance?.typescript
    if (ts?.javascriptDefaults && ts?.typescriptDefaults) {
      const commonCompiler = {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.NodeJs,
        allowNonTsExtensions: true,
        esModuleInterop: true,
        resolveJsonModule: true,
        noEmit: true,
      }

      const diagnosticsOptions = {
        noSemanticValidation: false,
        noSyntaxValidation: false,
        noSuggestionDiagnostics: false,
      }

      ts.javascriptDefaults.setEagerModelSync(true)
      ts.typescriptDefaults.setEagerModelSync(true)
      ts.javascriptDefaults.setDiagnosticsOptions(diagnosticsOptions)
      ts.typescriptDefaults.setDiagnosticsOptions(diagnosticsOptions)

      ts.javascriptDefaults.setCompilerOptions({
        ...commonCompiler,
        allowJs: true,
        checkJs: true,
        jsx: ts.JsxEmit.ReactJSX,
      })

      ts.typescriptDefaults.setCompilerOptions({
        ...commonCompiler,
        allowJs: false,
        checkJs: false,
        jsx: ts.JsxEmit.ReactJSX,
      })
    }
  } catch {
    // Keep editor usable if Monaco changes an API shape.
  }

  try {
    const json = monacoInstance?.json?.jsonDefaults
    if (json?.setDiagnosticsOptions) {
      json.setDiagnosticsOptions({
        validate: true,
        allowComments: true,
        enableSchemaRequest: false,
      })
    }
  } catch {
    // JSON worker is optional for editor startup resilience.
  }
}

