import { CODAMA_ERROR__VERSION_MISMATCH, CodamaError, logWarn } from '@codama/errors';
import { addToRenderMap, createRenderMap, mergeRenderMaps } from '@codama/fragments';
import { camelCase, pascalCase, snakeCase } from '@codama/fragments/casing';
import {
    CODAMA_VERSION,
    getAllAccounts,
    getAllDefinedTypes,
    getAllInstructionsWithSubs,
    getAllPrograms,
    getCodamaVersionMajor,
    InstructionNode,
    isNode,
    isNodeFilter,
    ProgramNode,
    structTypeNode,
} from '@codama/nodes';
import {
    extendVisitor,
    interceptFirstVisitVisitor,
    LinkableDictionary,
    NodeStack,
    pipe,
    recordLinkablesOnFirstVisitVisitor,
    recordNodeStackVisitor,
    staticVisitor,
    visit,
} from '@codama/visitors-core';

import { getTypeManifestVisitor } from './getTypeManifestVisitor';
import { ImportMap } from './ImportMap';
import { renderGoMod } from './renderGoMod';
import { renderValueNode } from './renderValueNodeVisitor';
import {
    assertValidRenderedAttributes,
    collectProgramPdas,
    getAccountDiscriminator,
    getDiscriminatorConstants,
    getImportFromFactory,
    getInstructionDataFields,
    getInstructionDiscriminator,
    getRemainderEncoding,
    getStructDataFields,
    isLiteralValueNode,
    LinkOverrides,
    render,
} from './utils';

export type GetRenderMapOptions = {
    dependencyMap?: Record<string, string>;
    // When set, a go.mod with this module path (and the pinned Go dependency
    // versions) is emitted next to the generated files; run `go mod tidy` in
    // the output folder afterwards.
    goModule?: string;
    linkOverrides?: LinkOverrides;
    renderParentInstructions?: boolean;
};

export function getRenderMapVisitor(options: GetRenderMapOptions = {}) {
    const linkables = new LinkableDictionary();
    const stack = new NodeStack();
    let program: ProgramNode | null = null;

    const renderParentInstructions = options.renderParentInstructions ?? false;
    const dependencyMap = options.dependencyMap ?? {};
    const getImportFrom = getImportFromFactory(options.linkOverrides ?? {});
    const typeManifestVisitor = getTypeManifestVisitor({
        getImportFrom,
    });

    return pipe(
        staticVisitor(() => createRenderMap(), {
            keys: ['rootNode', 'programNode', 'instructionNode', 'accountNode', 'definedTypeNode'],
        }),
        v =>
            extendVisitor(v, {
                visitAccount(node) {
                    const typeManifest = visit(node, typeManifestVisitor);
                    typeManifest.imports.add('github.com/gagliardetto/binary');

                    // Discriminator constants.
                    const fields = getStructDataFields(node);
                    const discriminatorConstants = getDiscriminatorConstants({
                        discriminatorNodes: node.discriminators ?? [],
                        fields,
                        getImportFrom,
                        prefix: node.identifier,
                        typeManifestVisitor,
                    });

                    // Seeds.
                    const seedsImports = new ImportMap();
                    const pda = node.pda ? linkables.get([...stack.getPath(), node.pda]) : undefined;
                    const pdaSeeds = pda?.seeds ?? [];
                    const seeds = pdaSeeds.map(seed => {
                        if (isNode(seed, 'variablePdaSeedNode')) {
                            const seedManifest = visit(seed.type, typeManifestVisitor);
                            seedsImports.mergeWith(seedManifest.imports);
                            return { ...seed, resolvedType: seed.type, typeManifest: seedManifest };
                        }
                        if (isNode(seed.value, 'programIdValueNode')) {
                            return seed;
                        }
                        const seedManifest = visit(seed.type, typeManifestVisitor);
                        const valueManifest = renderValueNode(seed.value, getImportFrom, true, { linkables, stack });
                        seedsImports.mergeWith(valueManifest.imports);
                        return { ...seed, resolvedType: seed.type, typeManifest: seedManifest, valueManifest };
                    });
                    const hasVariableSeeds = pdaSeeds.filter(isNodeFilter('variablePdaSeedNode')).length > 0;
                    const constantSeeds = seeds
                        .filter(isNodeFilter('constantPdaSeedNode'))
                        .filter(seed => !isNode(seed.value, 'programIdValueNode'));

                    const { imports } = typeManifest;

                    if (hasVariableSeeds) {
                        imports.mergeWith(seedsImports);
                    }

                    // Discriminator written on encode and validated on decode.
                    const accountDiscriminator = getAccountDiscriminator(node);
                    if (accountDiscriminator) {
                        imports.add('bytes');
                        imports.add('fmt');
                    }

                    // Account fields for field-by-field encoding/decoding.
                    const accountFields: {
                        discriminator: boolean;
                        identifier: string;
                        innerOptionType: string | null;
                        itemType: string | null;
                        remainder: string | null;
                    }[] = [];

                    fields.forEach(field => {
                        const fieldTypeVisitor = getTypeManifestVisitor({
                            getImportFrom,
                            nestedStruct: true,
                            parentName: pascalCase(node.identifier),
                        });
                        const manifest = visit(field.type, fieldTypeVisitor);
                        const innerOptionType = isNode(field.type, 'optionTypeNode')
                            ? manifest.type.slice(1) // Remove leading '*'
                            : null;
                        const remainder = getRemainderEncoding(field.type);
                        accountFields.push({
                            discriminator: accountDiscriminator?.fieldName === field.identifier,
                            identifier: field.identifier,
                            innerOptionType,
                            itemType: remainder?.item ? visit(remainder.item, fieldTypeVisitor).type : null,
                            remainder: remainder?.kind ?? null,
                        });
                    });

                    return createRenderMap(`account_${snakeCase(node.identifier)}.go`, {
                        content: render('accountsPage.njk', {
                            account: node,
                            accountFields,
                            constantSeeds,
                            discriminatorConstants: discriminatorConstants.render,
                            discriminatorKind: accountDiscriminator?.kind ?? null,
                            discriminatorVar: accountDiscriminator?.varName ?? null,
                            hasVariableSeeds,
                            imports: imports.mergeWith(discriminatorConstants.imports).toString(dependencyMap),
                            packageName: snakeCase(program?.identifier ?? 'generated'),
                            pda,
                            program,
                            seeds,
                            typeManifest,
                        }),
                    });
                },

                visitDefinedType(node) {
                    const typeManifest = visit(node, typeManifestVisitor);
                    const imports = new ImportMap().mergeWithManifest(typeManifest);

                    return createRenderMap(`type_${snakeCase(node.identifier)}.go`, {
                        content: render('definedTypesPage.njk', {
                            definedType: node,
                            imports: imports.toString(dependencyMap),
                            packageName: snakeCase(program?.identifier ?? 'generated'),
                            typeManifest,
                        }),
                    });
                },

                visitInstruction(node) {
                    // Discriminator the instruction is encoded with and decoded on.
                    const discriminator = getInstructionDiscriminator(node);

                    // Optional accounts: unset slots are filled with the program id
                    // (or dropped) in GetAccounts, and only the accounts up to the last
                    // required one must be present when decoding.
                    const instructionAccounts = node.accounts ?? [];
                    const instructionArguments = getInstructionDataFields(node);
                    const optionalAccountIndexes = instructionAccounts.flatMap((account, index) =>
                        account.isOptional ? [index] : [],
                    );
                    const minRequiredAccounts = instructionAccounts.reduce(
                        (last, account, index) => (account.isOptional ? last : index + 1),
                        0,
                    );

                    // Imports.
                    const imports = new ImportMap();
                    imports.add('github.com/gagliardetto/solana-go');
                    imports.add('github.com/gagliardetto/binary');
                    if (minRequiredAccounts > 0) {
                        imports.add('errors'); // Validate
                        imports.add('fmt'); // SetAccounts
                    }
                    if (discriminator) {
                        imports.add('bytes');
                        imports.add('fmt');
                    }

                    // canMergeAccountsAndArgs
                    const accountsAndArgsConflicts = getConflictsForInstructionAccountsAndArgs(node);
                    if (accountsAndArgsConflicts.length > 0) {
                        logWarn(
                            `[Go] Accounts and args of instruction [${node.identifier}] have the following ` +
                                `conflicting attributes [${accountsAndArgsConflicts.join(', ')}]. ` +
                                `Thus, the conflicting arguments will be suffixed with "Arg". ` +
                                'You may want to rename the conflicting attributes.',
                        );
                    }

                    // Discriminator constants.
                    const discriminatorConstants = getDiscriminatorConstants({
                        discriminatorNodes: node.discriminators ?? [],
                        fields: instructionArguments,
                        getImportFrom,
                        prefix: node.identifier,
                        typeManifestVisitor,
                    });

                    // Instruction args.
                    const instructionArgs: {
                        default: boolean;
                        discriminator: boolean;
                        identifier: string;
                        innerOptionType: string | null;
                        itemType: string | null;
                        optional: boolean;
                        remainder: string | null;
                        type: string;
                        value: string | null;
                    }[] = [];
                    let hasArgs = false;
                    let hasOptional = false;

                    instructionArguments.forEach(argument => {
                        const argumentVisitor = getTypeManifestVisitor({
                            getImportFrom,
                            nestedStruct: true,
                            parentName: `${pascalCase(node.identifier)}InstructionData`,
                        });
                        const manifest = visit(argument.type, argumentVisitor);
                        imports.mergeWith(manifest.imports);
                        const innerOptionType = isNode(argument.type, 'optionTypeNode')
                            ? manifest.type.slice(1) // Remove the leading '*' from *T
                            : null;

                        const hasDefaultValue = !!argument.defaultValue && isLiteralValueNode(argument.defaultValue);
                        let renderValue: string | null = null;
                        if (hasDefaultValue) {
                            const { imports: argImports, render: value } = renderValueNode(
                                argument.defaultValue,
                                getImportFrom,
                                undefined,
                                { linkables, stack },
                            );
                            imports.mergeWith(argImports);
                            renderValue = value;
                        }

                        hasArgs = hasArgs || argument.defaultValueStrategy !== 'omitted';
                        hasOptional = hasOptional || (hasDefaultValue && argument.defaultValueStrategy !== 'omitted');

                        const identifier = accountsAndArgsConflicts.includes(camelCase(argument.identifier))
                            ? `${argument.identifier}Arg`
                            : argument.identifier;

                        const remainder = getRemainderEncoding(argument.type);
                        instructionArgs.push({
                            default: hasDefaultValue && argument.defaultValueStrategy === 'omitted',
                            discriminator: discriminator?.fieldName === argument.identifier,
                            identifier,
                            innerOptionType,
                            itemType: remainder?.item ? visit(remainder.item, argumentVisitor).type : null,
                            optional: hasDefaultValue && argument.defaultValueStrategy !== 'omitted',
                            remainder: remainder?.kind ?? null,
                            type: manifest.type,
                            value: renderValue,
                        });
                    });

                    const struct = structTypeNode(instructionArguments);
                    const structVisitor = getTypeManifestVisitor({
                        getImportFrom,
                        parentName: `${pascalCase(node.identifier)}InstructionData`,
                    });
                    const typeManifest = visit(struct, structVisitor);

                    return createRenderMap(`instruction_${snakeCase(node.identifier)}.go`, {
                        content: render('instructionsPage.njk', {
                            discriminatorConstants: discriminatorConstants.render,
                            discriminatorKind: discriminator?.kind ?? null,
                            discriminatorVar: discriminator?.varName ?? null,
                            hasArgs,
                            hasOptional,
                            imports: imports.mergeWith(discriminatorConstants.imports).toString(dependencyMap),
                            instruction: { ...node, accounts: instructionAccounts },
                            instructionArgs,
                            minRequiredAccounts,
                            optionalAccountIndexes,
                            optionalAccountStrategy: node.optionalAccountStrategy ?? 'programId',
                            packageName: snakeCase(program?.identifier ?? 'generated'),
                            program,
                            typeManifest,
                        }),
                    });
                },

                visitProgram(node, { self }) {
                    program = node;
                    const pdaRegistry = collectProgramPdas(node, {
                        leavesOnly: !renderParentInstructions,
                        linkables,
                        stack,
                    });
                    let renders = mergeRenderMaps([
                        ...(node.accounts ?? []).map(account => visit(account, self)),
                        ...(node.definedTypes ?? []).map(type => visit(type, self)),
                        ...getAllInstructionsWithSubs(node, {
                            leavesOnly: !renderParentInstructions,
                        }).map(ix => visit(ix, self)),
                    ]);

                    // Errors.
                    if ((node.errors ?? []).length > 0) {
                        renders = addToRenderMap(renders, `errors.go`, {
                            content: render('errorsPage.njk', {
                                errors: node.errors ?? [],
                                imports: new ImportMap().toString(dependencyMap),
                                packageName: snakeCase(node.identifier),
                                program: node,
                            }),
                        });
                    }

                    // PDA find helpers.
                    if (pdaRegistry.entries.length > 0) {
                        const pdasImports = new ImportMap();
                        pdaRegistry.entries.forEach(entry => pdasImports.mergeWith(entry.imports));
                        renders = addToRenderMap(renders, `pdas.go`, {
                            content: render('pdasPage.njk', {
                                foreignPrograms: pdaRegistry.foreignPrograms,
                                imports: pdasImports.toString(dependencyMap),
                                packageName: snakeCase(node.identifier),
                                pdas: pdaRegistry.entries,
                                program: node,
                            }),
                        });
                    }

                    program = null;
                    return renders;
                },

                visitRoot(node, { self }) {
                    const programsToExport = getAllPrograms(node);
                    const accountsToExport = getAllAccounts(node);
                    const instructionsToExport = getAllInstructionsWithSubs(node, {
                        leavesOnly: !renderParentInstructions,
                    });
                    const definedTypesToExport = getAllDefinedTypes(node);
                    const hasAnythingToExport =
                        programsToExport.length > 0 ||
                        accountsToExport.length > 0 ||
                        instructionsToExport.length > 0 ||
                        definedTypesToExport.length > 0;

                    // Instructions DecodeInstruction can dispatch on, longest
                    // (offset + width) first so a short prefix never shadows a longer one.
                    const decodableInstructions = instructionsToExport
                        .flatMap(instruction => {
                            const discriminator = getInstructionDiscriminator(instruction);
                            return discriminator
                                ? [
                                      {
                                          bytes: discriminator.bytes,
                                          identifier: instruction.identifier as string,
                                          offset: discriminator.offset,
                                          varName: discriminator.varName,
                                      },
                                  ]
                                : [];
                        })
                        .sort(
                            (a, b) =>
                                b.offset + b.bytes.length - (a.offset + a.bytes.length) ||
                                a.identifier.localeCompare(b.identifier),
                        );
                    const singleUndiscriminatedInstruction =
                        instructionsToExport.length === 1 && decodableInstructions.length === 0
                            ? instructionsToExport[0]
                            : null;

                    if (instructionsToExport.length > 1) {
                        const decodableNames = new Set<string>(decodableInstructions.map(i => i.identifier));
                        const undecodable = instructionsToExport.filter(i => !decodableNames.has(i.identifier));
                        if (undecodable.length > 0) {
                            logWarn(
                                `[Go] Instructions [${undecodable.map(i => i.identifier).join(', ')}] have no leading ` +
                                    'constant discriminator and cannot be decoded by DecodeInstruction.',
                            );
                        }
                    }
                    const seenDiscriminators = new Map<string, string>();
                    decodableInstructions.forEach(instruction => {
                        const key = `${instruction.offset}:${instruction.bytes.join(',')}`;
                        const previous = seenDiscriminators.get(key);
                        if (previous) {
                            logWarn(
                                `[Go] Instructions [${previous}] and [${instruction.identifier}] share the same ` +
                                    'discriminator; DecodeInstruction will always pick the former.',
                            );
                        } else {
                            seenDiscriminators.set(key, instruction.identifier);
                        }
                    });

                    const ctx = {
                        accountsToExport,
                        decodableInstructions,
                        definedTypesToExport,
                        hasAnythingToExport,
                        instructionsToExport,
                        packageName:
                            programsToExport.length > 0 ? snakeCase(programsToExport[0].identifier) : 'generated',
                        programsToExport,
                        root: node,
                        singleUndiscriminatedInstruction,
                    };

                    return mergeRenderMaps([
                        createRenderMap({
                            ['go.mod']: options.goModule ? { content: renderGoMod(options.goModule) } : undefined,
                            ['instructions.go']: hasAnythingToExport
                                ? { content: render('instructionsMod.njk', ctx) }
                                : undefined,
                        }),
                        ...getAllPrograms(node).map(p => visit(p, self)),
                    ]);
                },
            }),
        v => recordNodeStackVisitor(v, stack),
        v => recordLinkablesOnFirstVisitVisitor(v, linkables),
        // Trees of another major version of the Codama standard have other node kinds and attributes,
        // so they are rejected before rendering anything, as are attributes that would be written
        // into generated code as they are but do not hold a value of their type, e.g. sizes that
        // are not numbers.
        v =>
            interceptFirstVisitVisitor(v, (node, next) => {
                if (
                    isNode(node, 'rootNode') &&
                    getCodamaVersionMajor(node.version) !== getCodamaVersionMajor(CODAMA_VERSION)
                ) {
                    throw new CodamaError(CODAMA_ERROR__VERSION_MISMATCH, {
                        codamaVersion: CODAMA_VERSION,
                        rootVersion: node.version,
                    });
                }
                assertValidRenderedAttributes(node);
                return next(node);
            }),
    );
}

function getConflictsForInstructionAccountsAndArgs(instruction: InstructionNode): string[] {
    const allNames = [
        // Compare camelCase forms, which the templates turn into the same Go names.
        ...(instruction.accounts ?? []).map(account => camelCase(account.identifier)),
        ...getInstructionDataFields(instruction).map(argument => camelCase(argument.identifier)),
    ];
    const duplicates = allNames.filter((e, i, a) => a.indexOf(e) !== i);
    return [...new Set(duplicates)];
}
