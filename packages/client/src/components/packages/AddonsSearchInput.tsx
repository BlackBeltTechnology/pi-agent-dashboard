/**
 * The Add-ons search field, shared by the Installed tab filter and the Browse search so both
 * tabs show the same control: magnifier icon + `type="search"` input on the contract input tokens.
 *
 * See change: addons-queue-strip-and-result-banners (moved from fix-addons-browse-schema-drift).
 */
import { mdiMagnify } from "@mdi/js";
import { Icon } from "@mdi/react";
import type { Ref } from "react";

export const ADDONS_SEARCH_INPUT_CLASS =
	"focus-ring min-h-[32px] w-full rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] pl-7 pr-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]";

export function AddonsSearchInput({ value, onChange, placeholder, ariaLabel, testId, inputRef, className = "" }: {
	value: string;
	onChange: (v: string) => void;
	placeholder: string;
	ariaLabel: string;
	testId: string;
	inputRef?: Ref<HTMLInputElement>;
	/** Extra classes on the wrapping label (layout only, e.g. `min-w-[160px] flex-1`). */
	className?: string;
}) {
	return (
		<label className={`relative block ${className}`}>
			<Icon path={mdiMagnify} size={0.6} aria-hidden className="absolute left-2 top-2 text-[var(--text-secondary)]" />
			<input
				type="search"
				ref={inputRef}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				placeholder={placeholder}
				aria-label={ariaLabel}
				data-testid={testId}
				className={ADDONS_SEARCH_INPUT_CLASS}
			/>
		</label>
	);
}
