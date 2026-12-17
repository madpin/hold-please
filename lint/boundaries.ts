// Lint rules for workspace imports and deterministic DSP math.

import { readdirSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { resolve, sep } from "node:path";
import ts from "typescript";

const engine = resolve("packages/engine");
const scene = resolve("packages/scene");
const server = resolve("apps/server");
const approximateMath = new Set(["sin", "cos", "exp", "log", "pow", "tanh"]);
const compilerOptions = { moduleResolution: ts.ModuleResolutionKind.Bundler };

for (const [directory, isEngine] of [
  [engine, true],
  [resolve("apps/web"), false],
] as const) {
  for (const file of readdirSync(directory, { recursive: true })) {
    if (
      !/\.[cm]?[jt]sx?$/.test(file) ||
      /(^|[/\\])(node_modules|dist)([/\\]|$)/.test(file)
    ) {
      continue;
    }
    const path = resolve(directory, file);
    const engineSource =
      isEngine && path.startsWith(resolve(engine, "src") + sep);
    const source = ts.createSourceFile(
      path,
      readFileSync(path, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );

    function report(node: ts.Node, message: string) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      console.error(`${path}:${line + 1} ${message}`);
      process.exitCode = 1;
    }

    function checkImport(specifier: ts.StringLiteralLike, typeOnly: boolean) {
      const name = specifier.text;
      const target = ts.resolveModuleName(name, path, compilerOptions, ts.sys)
        .resolvedModule?.resolvedFileName;
      if (isEngine) {
        if (
          engineSource &&
          (isBuiltin(name) || name === "bun" || name.startsWith("bun:"))
        ) {
          report(specifier, "The engine cannot import Node or Bun APIs.");
        } else if (name === "zod" || name.startsWith("zod/")) {
          report(specifier, "The engine cannot import Zod.");
        } else if (
          name === "@hold-please/scene" ||
          name.startsWith("@hold-please/scene/") ||
          target?.startsWith(scene + sep)
        ) {
          if (!typeOnly)
            report(specifier, "The engine can only import scene types.");
        }
      } else if (
        name === "@hold-please/server" ||
        name.startsWith("@hold-please/server/") ||
        target?.startsWith(server + sep)
      ) {
        report(specifier, "The web app cannot import the server.");
      }
    }

    function visit(node: ts.Node) {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteralLike(node.moduleSpecifier)
      ) {
        const typeOnly = ts.isImportDeclaration(node)
          ? node.importClause?.isTypeOnly
          : node.isTypeOnly;
        checkImport(node.moduleSpecifier, typeOnly === true);
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          node.expression.getText() === "require")
      ) {
        const argument = node.arguments[0];
        if (argument && ts.isStringLiteralLike(argument))
          checkImport(argument, false);
      }
      if (
        engineSource &&
        (ts.isPropertyAccessExpression(node) ||
          ts.isElementAccessExpression(node)) &&
        node.expression.getText() === "Math"
      ) {
        const member = ts.isPropertyAccessExpression(node)
          ? node.name.text
          : ts.isStringLiteralLike(node.argumentExpression)
            ? node.argumentExpression.text
            : "";
        if (approximateMath.has(member))
          report(node, `Math.${member} is implementation-dependent.`);
      }
      if (
        engineSource &&
        ts.isVariableDeclaration(node) &&
        node.initializer?.getText() === "Math" &&
        ts.isObjectBindingPattern(node.name)
      ) {
        for (const element of node.name.elements) {
          const property = element.propertyName ?? element.name;
          if (
            (ts.isIdentifier(property) || ts.isStringLiteralLike(property)) &&
            approximateMath.has(property.text)
          )
            report(
              element,
              `Math.${property.text} is implementation-dependent.`,
            );
        }
      }
      ts.forEachChild(node, visit);
    }

    if (engineSource) {
      for (const reference of source.libReferenceDirectives) {
        if (/^dom(\.|$)/i.test(reference.fileName))
          report(source, "The engine cannot use DOM libraries.");
      }
    }
    visit(source);
  }
}
