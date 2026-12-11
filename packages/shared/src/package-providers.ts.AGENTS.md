# package-providers.ts

Wire types of package-registered providers: `PackageProviderEntry` (+ `inputs` `PackageProviderInput`, `setUp`, `authMethods[].form`), `PackageProvidersResponse`, `PackageProviderRegistrationView`, `PackageProviderCredentialView` / `PackageProviderCredentialPatch`, refusal codes `PACKAGE_KEY_REQUIRED` / `PACKAGE_NO_CREDENTIAL` / `PACKAGE_KEY_VARIABLE`. Never a literal key. See change: package-registered-provider-loading; package-provider-setup.
