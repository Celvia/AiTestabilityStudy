# Functions with the largest branching-complexity (BC) drop

One entry per function (largest drop first). For each function the AI answer with the lowest BC score is shown. Counts are rough regex counts, not the analyzer's exact values; read the code to decide which pattern explains the gap.

## 1. jsx-eslint__eslint-plugin-react / lib_rules_no-arrow-function-lifecycle.js_24_getSignatureText
- BC score difference (function average, AI minus human): -0.786; answer shown: sample 3; similarity 0.1432
- rough counts human -> AI: if 0->5, switch 0->0, ternary 3->5, try 0->0, loops 0->1, throw 0->0, logical_ops 0->8, max_nesting 0->4


Human:
```js
{
  const fn = node.value;
  const params = fn.params.length > 0
    ? getText(context).slice(fn.params[0].range[0], fn.params[fn.params.length - 1].range[1])
    : '';
  const typeParameters = fn.typeParameters ? getText(context, fn.typeParameters) : '';
  const returnType = fn.returnType ? getText(context, fn.returnType) : '';
  return `${typeParameters}(${params})${returnType}`;
}
```

AI:
```js
{
  const fn = node.value;
  const sourceCode = getSourceCode(context);
  const text = getText(context);

  // start: type parameters if present, otherwise the opening paren of the params
  let start;
  let end;

  if (fn.typeParameters) {
    start = fn.typeParameters.range[0];
  } else {
    // find the opening paren of the params (or the single unparenthesized param)
    if (fn.params.length > 0) {
      const first = fn.params[0];
      const before = sourceCode.getTokenBefore(first);
      start = before && before.value === '(' && before.range[0] >= (node.value.range[0]) ? before.range[0] : first.range[0];
    } else {
      const arrow = sourceCode.getTokenBefore(fn.body, (t) => t.type === 'Punctuator' && t.value === '=>');
      const tokens = sourceCode.getTokensBetween(node.key, arrow || fn.body);
      const open = tokens.filter((t) => t.value === '(');
      // the parens belonging to the empty params are the last "()" pair before the arrow
      let idx = -1;
      for (let i = tokens.length - 2; i >= 0; i -= 1) {
        if (tokens[i].value === '(' && tokens[i + 1].value === ')') {
          idx = i;
          break;
        }
      }
      start = idx >= 0 ? tokens[idx].range[0] : (open[open.length - 1] || tokens[0]).range[0];
    }
  }

  if (fn.returnType) {
    end = fn.returnType.range[1];
  } else {
    const arrow = sourceCode.getTokenBefore(fn.body, (t) => t.type === 'Punctuator' && t.value === '=>');
    const beforeArrow = arrow ? sourceCode.getTokenBefore(arrow) : null;
    end = beforeArrow ? beforeArrow.range[1] : (fn.params.length > 0 ? fn.params[fn.params.length - 1].range[1] : start);
  }

  let result = text.slice(start, end);
  const needsParens = result.charAt(0) !== '(' && !fn.typeParameters;
  if (needsParens) {
    result = `(${result})`;
  }
  return result;
}
```

## 2. sindresorhus__ky / source_utils_merge.ts_238_resolveItemMarkers
- BC score difference (function average, AI minus human): -0.679; answer shown: sample 1; similarity 0.2
- rough counts human -> AI: if 1->8, switch 0->0, ternary 1->1, try 0->0, loops 1->3, throw 0->0, logical_ops 2->3, max_nesting 3->5


Human:
```js
{
	let resolved: Record<string, unknown> | unknown[] | undefined;
	for (const [key, item] of Object.entries(value)) {
		const replacement = resolveItem(item);
		if (replacement !== item) {
			resolved ??= Array.isArray(value) ? [...value] : {...value};
			// An array index is written through its string key, the same way `Object.entries()` gave it.
			(resolved as Record<string, unknown>)[key] = replacement;
		}
	}

	return resolved ?? value;
}
```

AI:
```js
{
	if (Array.isArray(value)) {
		let copy: unknown[] | undefined;
		for (let index = 0; index < value.length; index++) {
			if (!(index in value)) {
				continue;
			}

			const item = value[index];
			const resolvedItem = resolveItem(item);
			if (resolvedItem !== item && copy === undefined) {
				copy = [...value];
			}

			if (copy !== undefined) {
				copy[index] = resolvedItem;
			}
		}

		return copy ?? value;
	}

	let copy: Record<string, unknown> | undefined;
	for (const key of Reflect.ownKeys(value)) {
		if (!Object.prototype.propertyIsEnumerable.call(value, key)) {
			continue;
		}

		const item = (value as Record<PropertyKey, unknown>)[key];
		const resolvedItem = resolveItem(item);
		if (resolvedItem === item) {
			continue;
		}

		if (copy === undefined) {
			copy = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
			for (const ownKey of Reflect.ownKeys(value)) {
				if (Object.prototype.propertyIsEnumerable.call(value, ownKey)) {
					Object.defineProperty(copy, ownKey, {
						value: (value as Record<PropertyKey, unknown>)[ownKey],
						writable: true,
						enumerable: true,
						configurable: true,
					});
				}
			}
		}

		Object.defineProperty(copy, key, {
			value: resolvedItem,
			writable: true,
			enumerable: true,
			configurable: true,
		});
	}

	return copy ?? value;
}
```

## 3. stylelint__stylelint / lib_rules_function-no-unknown_index.mjs_94_getKnownFunctions
- BC score difference (function average, AI minus human): -0.643; answer shown: sample 2; similarity 0.3529
- rough counts human -> AI: if 1->2, switch 0->0, ternary 0->0, try 0->0, loops 0->7, throw 0->0, logical_ops 1->1, max_nesting 1->2


Human:
```js
{
	const cached = knownFunctionsByLexer.get(lexer);

	if (cached) return cached;

	/** @type {Array<SyntaxDescriptor | null>} */
	const syntaxDescriptors = [
		...Object.values(lexer.types),
		...Object.values(lexer.properties),
		...Object.values(lexer.atrules).flatMap((atrule) => [
			atrule.prelude,
			...Object.values(atrule.descriptors ?? {}),
		]),
	];

	const knownFunctions = new Set(syntaxDescriptors.flatMap(getFunctionNames));

	knownFunctionsByLexer.set(lexer, knownFunctions);

	return knownFunctions;
}
```

AI:
```js
{
	const cached = knownFunctionsByLexer.get(lexer);

	if (cached) return cached;

	/** @type {Set<string>} */
	const known = new Set();

	// Functions used inside property syntaxes
	for (const name of Object.keys(lexer.properties)) {
		for (const fn of getFunctionNames(lexer.getProperty(name))) known.add(fn);
	}

	// Functions used inside named types
	for (const name of Object.keys(lexer.types)) {
		for (const fn of getFunctionNames(lexer.getType(name))) known.add(fn);
	}

	// Functions used inside at-rule descriptors
	for (const atRuleName of Object.keys(lexer.atrules)) {
		const atRule = lexer.getAtrule(atRuleName);

		if (!atRule || !atRule.descriptors) continue;

		for (const descriptor of Object.values(atRule.descriptors)) {
			for (const fn of getFunctionNames(descriptor)) known.add(fn);
		}
	}

	knownFunctionsByLexer.set(lexer, known);

	return known;
}
```

## 4. jsx-eslint__eslint-plugin-react / lib_rules_function-component-definition.js_197_getOutermostFunction
- BC score difference (function average, AI minus human): -0.548; answer shown: sample 1; similarity 0.1866
- rough counts human -> AI: if 1->7, switch 0->0, ternary 0->1, try 0->0, loops 1->1, throw 0->0, logical_ops 2->6, max_nesting 1->3


Human:
```js
{
  let current = getRunningScope(scope);
  while (current !== variableScope && current.upper && getRunningScope(current.upper) !== variableScope) {
    current = getRunningScope(current.upper);
  }
  if (current !== variableScope) {
    return current.block;
  }
  // some scope managers have no scope for class field initializers, which run when the class is instantiated
  return getInstanceFieldValue(identifier);
}
```

AI:
```js
{
  let outermost = null;
  let current = scope;
  while (current) {
    const running = getRunningScope(current);
    if (running === variableScope) {
      break;
    }
    if (running.type === 'function') {
      outermost = running.block;
    } else if (running.type === 'class-field-initializer') {
      outermost = running.block;
    }
    if (!running.upper) {
      break;
    }
    current = running.upper;
  }
  const field = getInstanceFieldValue(identifier);
  if (field) {
    // an instance field initializer runs when the class is instantiated, like a function
    const fieldVariableScope = getScope && null;
    if (!outermost || field.range[0] >= outermost.range[0]) {
      if (!outermost || (outermost.range[0] <= field.range[0] && outermost.range[1] >= field.range[1])) {
        return outermost && outermost.range[0] < field.range[0] ? outermost : field;
      }
    }
    return fieldVariableScope || outermost;
  }
  return outermost;
}
```

## 5. stylelint__stylelint / lib_utils_substituteVarFunctions.mjs_81_substituteVarFunctionsRecursive
- BC score difference (function average, AI minus human): -0.536; answer shown: sample 2; similarity 0.4221
- rough counts human -> AI: if 2->7, switch 0->0, ternary 1->0, try 0->0, loops 0->2, throw 0->0, logical_ops 0->0, max_nesting 1->4


Human:
```js
{
	const substitutedValuesByValue = getOrInsertComputed(
		substitutedValuesByCustomPropertyValues,
		customPropertyValues,
		() => new Map(),
	);
	const cached = substitutedValuesByValue.get(value);

	if (cached) return cached;

	const tokens = tokenize({ css: value }).filter((token) => !isTokenEOF(token));
	const substitutionsOfVarFunctions = findVarFunctions(parseListOfComponentValues(tokens)).map(
		(varFunction) => substituteVarFunction(varFunction, customPropertyValues, substitutingNames),
	);
	const combinationCount = substitutionsOfVarFunctions.reduce(
		(count, substitutions) => count * substitutions.length,
		1,
	);
	const substitutedValues =
		combinationCount > MAX_SUBSTITUTED_VALUES
			? []
			: getCombinations(substitutionsOfVarFunctions).map((substitutions) => ({
					tokens: spliceTokens(tokens, substitutions),
					substitutions,
				}));

	// Bounded, as the values of reference files are shared across linted files
	if (substitutedValuesByValue.size < MAX_CACHE_SIZE) {
		substitutedValuesByValue.set(value, substitutedValues);
	}

	return substitutedValues;
}
```

AI:
```js
{
	let cache = getOrInsertComputed(
		substitutedValuesByCustomPropertyValues,
		customPropertyValues,
		() => new Map(),
	);

	const cacheKey = `${substitutingNames.join(',')}|${value}`;
	const cached = cache.get(cacheKey);

	if (cached) return cached;

	const tokens = tokenize({ css: value });
	const componentValues = parseListOfComponentValues(tokens.slice());
	const varFunctions = findVarFunctions(componentValues);

	/** @type {SubstitutedValue[]} */
	let results;

	if (varFunctions.length === 0) {
		results = [
			{
				tokens: tokens.filter((token) => !isTokenEOF(token)),
				substitutions: [],
			},
		];
	} else {
		const lists = [];
		let failed = false;

		for (const varFunction of varFunctions) {
			const substitutions = substituteVarFunction(
				varFunction,
				customPropertyValues,
				substitutingNames,
			);

			if (substitutions.length === 0) {
				failed = true;
				break;
			}

			lists.push(substitutions);
		}

		if (failed) {
			results = [];
		} else {
			let total = 1;

			for (const list of lists) {
				total *= list.length;

				if (total > MAX_SUBSTITUTED_VALUES) break;
			}

			if (total > MAX_SUBSTITUTED_VALUES) {
				results = [];
			} else {
				results = getCombinations(lists).map((substitutions) => ({
					tokens: spliceTokens(
						tokens.filter((token) => !isTokenEOF(token)),
						substitutions,
					),
					substitutions,
				}));
			}
		}
	}

	if (cache.size < MAX_CACHE_SIZE) cache.set(cacheKey, results);

	return results;
}
```

## 6. konvajs__konva / src_Layer.ts_33_getHitShape
- BC score difference (function average, AI minus human): -0.536; answer shown: sample 3; similarity 0.1283
- rough counts human -> AI: if 0->3, switch 0->0, ternary 1->0, try 0->0, loops 0->3, throw 0->0, logical_ops 0->1, max_nesting 0->4


Human:
```js
{
  return data[i + 3] >= 128
    ? shapes[Util.getHitColorKey(data[i], data[i + 1], data[i + 2])]
    : undefined;
}
```

AI:
```js
{
  const a = data[i + 3];
  if (a < 128) {
    return undefined;
  }
  const hex = (r: number, g: number, b: number) =>
    '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  const r = data[i],
    g = data[i + 1],
    b = data[i + 2];
  const exact = shapes[hex(r, g, b)];
  if (exact || a === 255) {
    return exact;
  }
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  for (let dr = -1; dr <= 1; dr++) {
    for (let dg = -1; dg <= 1; dg++) {
      for (let db = -1; db <= 1; db++) {
        const key = hex(clamp(r + dr), clamp(g + dg), clamp(b + db));
        const shape = shapes[key];
        if (shape) {
          return shape;
        }
      }
    }
  }
  return undefined;
}
```

## 7. konvajs__konva / src_Canvas.ts_145_setSizeIfChanged
- BC score difference (function average, AI minus human): -0.524; answer shown: sample 3; similarity 0.2941
- rough counts human -> AI: if 1->1, switch 0->0, ternary 0->2, try 0->0, loops 0->0, throw 0->0, logical_ops 1->7, max_nesting 1->1


Human:
```js
{
    if (
      this.width !== this._bitmapSize(width) ||
      this.height !== this._bitmapSize(height)
    ) {
      this.setSize(width, height);
    }
  }
```

AI:
```js
{
  // compare in the same normalized form setSize stores, so a missing or
  // non-finite size matches what setSize would have produced
  const w = isFinite(width ?? 0) ? width || 0 : 0;
  const h = isFinite(height ?? 0) ? height || 0 : 0;
  if (
    w === this._logicalWidth &&
    h === this._logicalHeight &&
    this._bitmapSize(w) === this._canvas.width &&
    this._bitmapSize(h) === this._canvas.height
  ) {
    return;
  }
  this.setSize(width, height);
}
```

## 8. jsx-eslint__eslint-plugin-react / lib_rules_boolean-prop-naming.js_255_getWrapperPropsTypeArgument
- BC score difference (function average, AI minus human): -0.417; answer shown: sample 3; similarity 0.3039
- rough counts human -> AI: if 1->7, switch 0->0, ternary 1->0, try 0->0, loops 1->0, throw 0->0, logical_ops 4->6, max_nesting 2->3


Human:
```js
{
      let current = node;
      while (utils.isPragmaComponentWrapper(current) && current.arguments.length > 0) {
        const callee = current.callee;
        const index = WRAPPER_PROPS_TYPE_ARGUMENT_INDEX.get(
          callee.type === 'MemberExpression' ? callee.property.name : callee.name
        );
        const typeArguments = propsUtil.getTypeArguments(current);
        if (typeof index !== 'undefined' && typeArguments && typeArguments.params && typeArguments.params[index]) {
          return typeArguments.params[index];
        }
        current = current.arguments[0];
      }
      return undefined;
    }
```

AI:
```js
{
  if (!node || !astUtil.isCallExpression(node)) {
    return;
  }

  const callee = node.callee;
  let name;
  if (callee.type === 'Identifier') {
    name = callee.name;
  } else if (callee.type === 'MemberExpression' && callee.property && callee.property.type === 'Identifier') {
    name = callee.property.name;
  }

  if (WRAPPER_PROPS_TYPE_ARGUMENT_INDEX.has(name)) {
    const typeArguments = propsUtil.getTypeArguments(node);
    if (typeArguments && Array.isArray(typeArguments.params)) {
      const typeArgument = typeArguments.params[WRAPPER_PROPS_TYPE_ARGUMENT_INDEX.get(name)];
      if (typeArgument) {
        return typeArgument;
      }
    }
  }

  // Nested wrappers, e.g. `memo(forwardRef<Ref, Props>(...))`
  const firstArg = node.arguments && node.arguments[0];
  if (firstArg && astUtil.isCallExpression(firstArg)) {
    return getWrapperPropsTypeArgument(firstArg);
  }
}
```

## 9. stylelint__stylelint / lib_cli.mjs_847_normalizeFlagValue
- BC score difference (function average, AI minus human): -0.411; answer shown: sample 2; similarity 0.4252
- rough counts human -> AI: if 4->8, switch 0->0, ternary 3->6, try 0->0, loops 0->0, throw 0->0, logical_ops 1->1, max_nesting 1->2


Human:
```js
{
	if (value === undefined) {
		return flag.multiple ? [] : flag.default;
	}

	if (Array.isArray(value)) {
		return value.map((entry) => normalizeFlagValue(flag, entry)).filter(isString);
	}

	if (flag.type === 'boolean') {
		// An inline value, as in `--cache=false`, stays a string so that `main()` can report it.
		return value;
	}

	if (value === true) {
		// A flag given without a value has the empty string when its value is optional, as in a bare `--fix`, and no value otherwise.
		return flag.optionalValue ? '' : undefined;
	}

	return flag.type === 'number' && isString(value) ? Number(value) : value;
}
```

AI:
```js
{
	if (value === undefined) {
		return flag.multiple ? [] : flag.default;
	}

	if (flag.multiple) {
		const values = Array.isArray(value) ? value : [value];

		if (flag.optionalValue) {
			// A bare flag parses as `true`, which stands for the empty string
			return values.map((v) => (v === true ? '' : String(v)));
		}

		return values.map(String);
	}

	if (Array.isArray(value)) {
		value = value[value.length - 1];
	}

	if (flag.type === 'boolean') {
		return value;
	}

	if (flag.optionalValue) {
		return value === true ? '' : String(value);
	}

	if (flag.type === 'number') {
		if (isString(value) && value.trim() !== '') {
			const number = Number(value);

			return Number.isNaN(number) ? undefined : number;
		}

		return undefined;
	}

	return isString(value) ? value : undefined;
}
```

## 10. stylelint__stylelint / lib_rules_value-type-custom-property-required-list_index.mjs_333_addEnclosingFunctions
- BC score difference (function average, AI minus human): -0.393; answer shown: sample 1; similarity 0.4046
- rough counts human -> AI: if 2->4, switch 0->0, ternary 0->0, try 0->0, loops 1->1, throw 0->0, logical_ops 0->3, max_nesting 4->4


Human:
```js
{
	walk(cssTreeValueNode, {
		visit: 'Function',
		enter(node) {
			if (!node.loc) return;

			for (const fragment of fragments) {
				if (isWithinRange(fragment, node.loc.start.offset, node.loc.end.offset)) {
					fragment.functions.push(node.name);
				}
			}
		},
	});
}
```

AI:
```js
{
	if (fragments.length === 0) return;

	walk(cssTreeValueNode, {
		/**
		 * @this {WalkContext}
		 * @param {CssNode} node
		 */
		enter(node) {
			if (node.type !== 'Function' || !node.loc) return;

			const { start, end } = node.loc;
			const name = node.name;

			for (const fragment of fragments) {
				if (fragment.start >= start.offset && fragment.end <= end.offset) {
					// A function node as the fragment itself is not enclosed by itself
					if (fragment.start === start.offset && fragment.end === end.offset) continue;

					fragment.functions.push(name);
				}
			}
		},
	});
}
```

## 11. foliojs__pdfkit / lib_mixins_acroform.js_79_mapVisibility
- BC score difference (function average, AI minus human): -0.393; answer shown: sample 2; similarity 0.0739
- rough counts human -> AI: if 1->5, switch 0->0, ternary 0->0, try 0->0, loops 0->1, throw 0->0, logical_ops 0->0, max_nesting 1->2


Human:
```js
{
  if (options.hidden) {
    // Hidden (2) + Print (4): not shown or interactive until an action
    // reveals it (e.g. a sibling field's onClick), but still printable once
    // it is.
    pdfObject.F = 6;
  }
}
```

AI:
```js
{
  // Annotation flags (PDF spec Table 165/168): the value is stored in /F
  // and formAnnotation() fills in 4 (print) when it is left undefined.
  const ANNOTATION_FLAGS = {
    invisible: 1,
    hidden: 2,
    print: 4,
    noZoom: 8,
    noRotate: 16,
    noView: 32,
    readOnly: 64,
    locked: 128,
    toggleNoView: 256,
    lockedContents: 512,
  };

  let flags = options.F;
  if (typeof flags !== 'number') {
    flags = undefined;
  }

  // Named flags are applied on top of any numeric value. A named flag set
  // to false clears the bit, which lets callers turn off print.
  const names = ['invisible', 'hidden', 'print', 'noZoom', 'noRotate', 'noView', 'locked', 'toggleNoView', 'lockedContents'];
  for (const name of names) {
    if (options[name] === undefined) {
      continue;
    }
    if (flags === undefined) {
      flags = 4;
    }
    if (options[name]) {
      flags |= ANNOTATION_FLAGS[name];
    } else {
      flags &= ~ANNOTATION_FLAGS[name];
    }
  }

  if (flags !== undefined) {
    pdfObject.F = flags;
  }
}
```

## 12. Leaflet__Leaflet / src_layer_marker_Marker.js_511__updateRise
- BC score difference (function average, AI minus human): -0.393; answer shown: sample 1; similarity 0.5333
- rough counts human -> AI: if 3->6, switch 0->0, ternary 0->0, try 0->0, loops 0->0, throw 0->0, logical_ops 1->2, max_nesting 1->2


Human:
```js
{
		if (e?.type.startsWith('pointer')) {
			/** @type {boolean} */
			this._hovered = e.type === 'pointerover';
		} else if (e) {
			/** @type {boolean} */
			this._focused = e.type === 'focusin';
		}
		if (this._hovered || this._focused) {
			this._bringToFront();
		} else {
			this._resetZIndex();
		}
	}
```

AI:
```js
{
	if (e) {
		if (e.type === 'pointerover') {
			this._hovered = true;
		} else if (e.type === 'pointerout') {
			this._hovered = false;
		} else if (e.type === 'focusin') {
			this._focused = true;
		} else if (e.type === 'focusout') {
			this._focused = false;
		}
	}

	if (this._focused || (this.options.riseOnHover && this._hovered)) {
		this._bringToFront();
	} else {
		this._resetZIndex();
	}
}
```

## 13. Leaflet__Leaflet / src_core_Class.js_18_getHookPlan
- BC score difference (function average, AI minus human): -0.393; answer shown: sample 2; similarity 0.4333
- rough counts human -> AI: if 2->4, switch 0->0, ternary 0->0, try 0->0, loops 1->3, throw 0->0, logical_ops 2->3, max_nesting 3->4


Human:
```js
{
	let plan = hookPlans.get(cls);
	if (plan?.version !== hooksVersion) {
		plan = {version: hooksVersion, runners: 0, hooks: []};
		for (let c = cls; c !== Function.prototype; c = Object.getPrototypeOf(c)) {
			if (Object.hasOwn(c, 'initHooks') && c.initHooks) { plan.runners++; }
			plan.hooks.unshift(...(ownHooks.get(c) ?? []));
		}
		hookPlans.set(cls, plan);
	}
	return plan;
}
```

AI:
```js
{
	let plan = hookPlans.get(cls);
	if (plan && plan.version === hooksVersion) {
		return plan;
	}
	let runners = 0;
	/** @type {Function[]} */
	const hooks = [];
	/** @type {any[]} */
	const chain = [];
	for (let c = /** @type {any} */ (cls); typeof c === 'function' && c !== Function.prototype; c = Object.getPrototypeOf(c)) {
		chain.push(c);
	}
	// parents first
	for (let i = chain.length - 1; i >= 0; i--) {
		const c = chain[i];
		if (Object.hasOwn(c, 'initHooks') && c.initHooks) {
			runners++;
		}
		const own = ownHooks.get(c);
		if (own) {
			for (const h of own) {
				if (!hooks.includes(h)) {
					hooks.push(h);
				}
			}
		}
	}
	plan = {version: hooksVersion, runners, hooks};
	hookPlans.set(cls, plan);
	return plan;
}
```

## 14. i18next__i18next / src_i18next.js_31_configuredLanguageCodes
- BC score difference (function average, AI minus human): -0.304; answer shown: sample 2; similarity 0.3376
- rough counts human -> AI: if 3->9, switch 0->0, ternary 0->0, try 0->0, loops 0->0, throw 0->0, logical_ops 5->4, max_nesting 2->2


Human:
```js
{
  const codes = [].concat(options.supportedLngs || [], options.preload || []);
  codes.push(...Object.keys(options.resources || {}));
  const fallbackLng = options.fallbackLng;
  if (isString(fallbackLng) || Array.isArray(fallbackLng)) codes.push(...[].concat(fallbackLng));
  else if (fallbackLng && typeof fallbackLng === 'object') {
    Object.keys(fallbackLng).forEach((code) => {
      if (code !== 'default') codes.push(code);
      codes.push(...[].concat(fallbackLng[code]));
    });
  }
  return codes;
}
```

AI:
```js
{
  const codes = new Set();
  const add = (c) => {
    if (isString(c)) codes.add(c);
  };
  const addAll = (v) => {
    if (isString(v)) add(v);
    else if (Array.isArray(v)) v.forEach(add);
  };
  if (!options) return codes;

  addAll(options.supportedLngs);
  addAll(options.preload);

  const { fallbackLng } = options;
  if (isString(fallbackLng) || Array.isArray(fallbackLng)) {
    addAll(fallbackLng);
  } else if (fallbackLng && typeof fallbackLng === 'object') {
    // object form: { default: [...], 'de-CH': ['fr', 'it'] }
    Object.keys(fallbackLng).forEach((key) => {
      if (key !== 'default') add(key);
      addAll(fallbackLng[key]);
    });
  }

  if (options.resources && typeof options.resources === 'object') {
    Object.keys(options.resources).forEach(add);
  }

  if (isString(options.lng) && false) add(options.lng);

  return codes;
}
```

## 15. jsx-eslint__eslint-plugin-react / lib_rules_destructuring-assignment.js_107_getComponent
- BC score difference (function average, AI minus human): -0.298; answer shown: sample 3; similarity 0.2911
- rough counts human -> AI: if 1->2, switch 0->0, ternary 1->0, try 0->0, loops 0->0, throw 0->0, logical_ops 1->5, max_nesting 1->2


Human:
```js
{
      const component = components.get(node);
      if (component) {
        return component;
      }
      const wrapper = utils.getPragmaComponentWrapper(node);
      // only the wrapped function itself, not e.g. `memo`'s comparator
      return wrapper && utils.getWrappedComponentNode(wrapper) === node ? components.get(wrapper) : null;
    }
```

AI:
```js
{
  const wrapper = node && node.parent;
  if (
    wrapper
    && wrapper.type === 'CallExpression'
    && wrapper.arguments
    && wrapper.arguments[0] === node
    && utils.isPragmaComponentWrapper(wrapper)
  ) {
    const wrapped = components.get(wrapper);
    if (wrapped) {
      return wrapped;
    }
  }
  return components.get(node);
}
```

## 16. stylelint__stylelint / lib_utils_levenshteinDistance.mjs_10_levenshteinDistance
- BC score difference (function average, AI minus human): -0.286; answer shown: sample 2; similarity 0.3378
- rough counts human -> AI: if 0->3, switch 0->0, ternary 1->1, try 0->0, loops 2->3, throw 0->0, logical_ops 0->0, max_nesting 2->2


Human:
```js
{
	// Each entry holds the distance from the current prefix of `a` to a non-empty
	// prefix of `b`. The row is updated in place, one character of `a` at a time.
	const row = Array.from({ length: b.length }, (_, index) => index + 1);

	let distance = b.length;

	for (let i = 1; i <= a.length; i++) {
		const code = a.charCodeAt(i - 1);
		let diagonal = i - 1;
		let left = i;

		for (const [index, above] of row.entries()) {
			const substitutionCost = code === b.charCodeAt(index) ? 0 : 1;
			const current = Math.min(above + 1, left + 1, diagonal + substitutionCost);

			row[index] = current;
			diagonal = above;
			left = current;
		}

		distance = left;
	}

	return distance;
}
```

AI:
```js
{
	if (a === b) return 0;

	const aLen = a.length;
	const bLen = b.length;

	if (aLen === 0) return bLen;

	if (bLen === 0) return aLen;

	let prev = new Array(bLen + 1);
	let curr = new Array(bLen + 1);

	for (let j = 0; j <= bLen; j++) {
		prev[j] = j;
	}

	for (let i = 1; i <= aLen; i++) {
		curr[0] = i;

		const aCode = a.charCodeAt(i - 1);

		for (let j = 1; j <= bLen; j++) {
			const cost = aCode === b.charCodeAt(j - 1) ? 0 : 1;

			curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
		}

		const tmp = prev;

		prev = curr;
		curr = tmp;
	}

	return prev[bLen];
}
```

## 17. konvajs__konva / src_shapes_Arrow.ts_44__getStrokePadding
- BC score difference (function average, AI minus human): -0.286; answer shown: sample 2; similarity 0.1566
- rough counts human -> AI: if 0->2, switch 0->0, ternary 1->1, try 0->0, loops 0->0, throw 0->0, logical_ops 2->4, max_nesting 0->1


Human:
```js
{
    // Arrowheads have joins even when the shaft is a single straight line.
    return super._getStrokePadding(
      this.pointerAtBeginning() || this.pointerAtEnding()
        ? this.miterLimit() || 10
        : undefined
    );
  }
```

AI:
```js
{
  const padding = super._getStrokePadding();
  if (!this.stroke() || !this.strokeEnabled()) {
    return padding;
  }
  const hasPointer =
    (this.pointerAtEnding() || this.pointerAtBeginning()) &&
    this.points().length >= 4;
  if (!hasPointer) {
    return padding;
  }
  // miter joins on arrow pointers can extend well beyond half stroke width
  const strokeWidth = this.strokeWidth();
  const length = this.pointerLength();
  const width = this.pointerWidth();
  // sharpness of the pointer tip: miter length ratio = 1 / sin(theta / 2)
  const halfAngle = Math.atan2(width / 2, length || 1e-6);
  const miterRatio = halfAngle > 0 ? 1 / Math.sin(halfAngle) : 1;
  const limit = Math.min(miterRatio, 10);
  return Math.max(padding, (strokeWidth / 2) * limit);
}
```

## 18. mlc-ai__web-llm / src_support.ts_464_planImageResize
- BC score difference (function average, AI minus human): -0.286; answer shown: sample 1; similarity 0.4757
- rough counts human -> AI: if 1->1, switch 0->0, ternary 0->0, try 0->0, loops 0->0, throw 0->0, logical_ops 0->4, max_nesting 2->2


Human:
```js
{
  if (resize.mode === "stretch") {
    return { width: resize.width, height: resize.height, left: 0, top: 0 };
  }
  const scale = Math.max(
    resize.height / sourceHeight,
    resize.width / sourceWidth,
  );
  const width = Math.round(sourceWidth * scale);
  const height = Math.round(sourceHeight * scale);
  return {
    width,
    height,
    left: Math.floor((width - resize.width) / 2),
    top: Math.floor((height - resize.height) / 2),
  };
}
```

AI:
```js
{
  const tw = resize.width;
  const th = resize.height;
  const r = resize as unknown as Record<string, unknown>;
  const mode = (r.mode ?? r.type ?? r.kind ?? r.strategy ?? r.method) as
    | string
    | undefined;
  if (mode === "stretch") {
    return { width: tw, height: th, left: 0, top: 0 };
  }
  const scale = Math.max(tw / sourceWidth, th / sourceHeight);
  const width = Math.max(tw, Math.round(sourceWidth * scale));
  const height = Math.max(th, Math.round(sourceHeight * scale));
  return {
    width,
    height,
    left: Math.floor((width - tw) / 2),
    top: Math.floor((height - th) / 2),
  };
}
```

## 19. stylelint__stylelint / lib_rules_property-layout-mappings_index.mjs_403_getValueBySide
- BC score difference (function average, AI minus human): -0.286; answer shown: sample 1; similarity 0.2889
- rough counts human -> AI: if 0->1, switch 0->0, ternary 1->0, try 0->0, loops 0->0, throw 0->0, logical_ops 0->4, max_nesting 1->2


Human:
```js
{
	// Two side values run vertical then horizontal, whereas axis values run x then y
	const [top = '', right = top, bottom = top, left = right] = isAxisShorthand
		? componentValues.toReversed()
		: componentValues;

	return { top, right, bottom, left };
}
```

AI:
```js
{
	const [first, second, third, fourth] = componentValues;

	assert(first);

	if (isAxisShorthand) {
		const vertical = second ?? first;

		return { top: vertical, right: first, bottom: vertical, left: first };
	}

	const right = second ?? first;
	const bottom = third ?? first;
	const left = fourth ?? right;

	return { top: first, right, bottom, left };
}
```

## 20. mlc-ai__web-llm / src_streaming.ts_75_lazyAsyncIterable
- BC score difference (function average, AI minus human): -0.262; answer shown: sample 1; similarity 0.6984
- rough counts human -> AI: if 4->8, switch 0->0, ternary 1->2, try 1->1, loops 0->0, throw 5->6, logical_ops 1->2, max_nesting 4->4


Human:
```js
{
  let sourcePromise: Promise<AsyncIterator<T>> | undefined;
  let closed = false;
  const getSource = (): Promise<AsyncIterator<T>> => {
    sourcePromise ??= factory().then((source) =>
      source[Symbol.asyncIterator](),
    );
    return sourcePromise;
  };
  const iterator: AsyncIterableIterator<T> = {
    async next(): Promise<IteratorResult<T, void>> {
      if (closed) {
        return { done: true, value: undefined };
      }
      try {
        const result = await (await getSource()).next();
        closed = result.done === true;
        return result;
      } catch (err) {
        closed = true;
        throw err;
      }
    },
    async return(): Promise<IteratorResult<T, void>> {
      closed = true;
      if (sourcePromise !== undefined) {
        const source = await sourcePromise;
        await source.return?.();
      }
      return { done: true, value: undefined };
    },
    async throw(err?: unknown): Promise<IteratorResult<T, void>> {
      closed = true;
      if (sourcePromise !== undefined) {
        const source = await sourcePromise;
        if (source.throw !== undefined) {
          return source.throw(err);
        }
      }
      throw err;
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
  return iterator;
}
```

AI:
```js
{
  let iteratorPromise: Promise<AsyncIterator<T>> | undefined;
  let finished = false;
  const getIterator = (): Promise<AsyncIterator<T>> => {
    iteratorPromise ??= factory().then((iterable) =>
      iterable[Symbol.asyncIterator](),
    );
    return iteratorPromise;
  };
  const iterator: AsyncIterableIterator<T> = {
    async next(): Promise<IteratorResult<T, void>> {
      if (finished) {
        return { done: true, value: undefined };
      }
      try {
        const result = await (await getIterator()).next();
        if (result.done) {
          finished = true;
        }
        return result;
      } catch (err) {
        finished = true;
        throw err;
      }
    },
    async return(value?: unknown): Promise<IteratorResult<T, void>> {
      if (finished && iteratorPromise === undefined) {
        return { done: true, value: undefined };
      }
      finished = true;
      if (iteratorPromise === undefined) {
        // Never started: do not construct the resource just to close it.
        return { done: true, value: undefined };
      }
      const inner = await iteratorPromise;
      if (inner.return !== undefined) {
        await inner.return(value);
      }
      return { done: true, value: undefined };
    },
    async throw(err?: unknown): Promise<IteratorResult<T, void>> {
      finished = true;
      if (iteratorPromise === undefined) {
        throw err;
      }
      const inner = await iteratorPromise;
      if (inner.throw !== undefined) {
        return (await inner.throw(err)) as IteratorResult<T, void>;
      }
      if (inner.return !== undefined) {
        await inner.return(undefined);
      }
      throw err;
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
  return iterator;
}
```
