// What the carrier (Telnyx) asked for, read from `GET /v2/requirements` on 2026-12-04, for a few countries and number
// types: the `dev` carrier's stand-in data (dev-regulatory.ts), so the number request flow and its form run in tests and
// local development as they do against Telnyx. The descriptions and examples are the carrier's own words.
import type { CarrierRequirement } from './provider.ts'

/** By "<country>:<number type>". */
export const DEV_REQUIREMENTS: Readonly<Record<string, readonly CarrierRequirement[]>> = {
  'GB:local': [
    {
      id: '1ce58926-d0d9-41c7-be1b-23b7bbbc572d',
      name: 'Company Website URL (Business Use Only)',
      type: 'textual',
      description:
        "A valid URL pointing to the active public-facing website of the business associated with the phone number. Required for business end users only. The URL must use http:// or https:// scheme and must resolve to a live website that clearly identifies the business by its registered or trading name. Social media profiles (Facebook, Instagram, LinkedIn pages) are generally not acceptable as a substitute for a primary business website unless the business has no other web presence and this is approved at the country level. Parked domains, 'coming soon' pages, and 404 pages are not acceptable.",
      example:
        'https://telnyx.com/ or https://www.example-florist.com. The URL must resolve to a live, working website that visibly represents the business named on the order.',
      acceptance: {},
    },
    {
      id: '1cfde0b1-f85e-4444-9c1a-413cfa3f079f',
      name: 'Passport/ID Copy OR Business Registration Certificate (Depending on Use Case)',
      type: 'document',
      description:
        "For NUMBERS REGISTERED TO A COMPANY: accept official documentation issued by a government, business registry, tax authority, licensing authority, or equivalent recognized institution that reasonably establishes the business's identity, existence, or registration. This includes official correspondence, not just registration certificates. The document must identify the business by name and contain sufficient supporting information to establish its identity. A specific registration number or registered address is not mandatory. For NUMBERS REGISTERED TO A PERSON: accept a passport, national ID, driver's license, residence permit, or equivalent officially issued identity document. Documents must be sufficiently legible and unexpired where expiration dates apply. Equivalent documentation from any country or jurisdiction is acceptable.",
      example:
        "Company use case: certificate of incorporation, business registration certificate, tax registration document, official tax correspondence, tax assessment, payment plan confirmation, business license, registry extract, or equivalent official documentation. Personal use case: passport, national ID, driver's license, residence permit, or equivalent official identity document. Color, grayscale, scanned, photographed, and electronic documents are acceptable when relevant information is readable. Examples are non-exhaustive.",
      acceptance: {},
    },
    {
      id: '2708e569-696a-4fc7-9305-5fdb3eb9c7dd',
      name: 'Contact Information (Name, Business Name, Phone Number)',
      type: 'textual',
      description:
        "Contact information for the business or end user, including: (1) the name of the contact person (full given name and family name), (2) the business name when the end user is a business (registered legal name where applicable; may be omitted or stated as 'N/A' for individual end users), and (3) one or more contact phone numbers where the business or end user can be reached. Contact person name and at least one phone number are mandatory; business name is required only when the end user is a business entity. Phone numbers should be in international E.164 format where possible.",
      example:
        'Contact: Maria García López | Business: Bloom & Petal Florist Ltd. | Phone: +34 612 345 678. For individual end users: Contact: John Smith | Business: N/A | Phone: +1 (555) 123-4567.',
      acceptance: {},
    },
    {
      id: 'b0197fa1-c2fd-4500-9875-2c658b2396eb',
      name: 'Proof of Address (Recent Bill or Invoice)',
      type: 'document',
      description:
        "A document evidencing the customer's physical address. Acceptable documents include government-issued identification, official government documents, utility bills, telecommunications provider invoices, bank statements, insurance documents, and other recognized proof-of-address documents. Government-issued documents are not subject to the 3-month issue-date restriction. Acceptable government documents include national identity cards (ID cards), passports, driver's licenses, residence permits, government-issued residency cards, government-issued address certificates, tax notices, official government correspondence, and other government-issued documents confirming the customer's residential or registered business address. Government-issued identification documents with an expiration date must be valid and unexpired at the time of submission. Government correspondence and other official government documents without an expiration date may be accepted regardless of their issue date. Non-government documents must have been issued within the past 3 months (90 days) relative to submission. Acceptable non-government documents include utility bills (electricity, water, gas, internet, landline telephone), invoices from the customer's current telecommunications provider, bank statements, insurance policy documents, invoices from recognized service providers, and other official statements confirming the customer's physical address. All submitted documents must clearly display the full name of the individual or registered business name matching the order, the complete physical address (street, postal code, city, country), and the issuing authority or organization. Non-government documents must also display a verifiable issue date. Government-issued identification documents must display an expiration date where applicable. Documents that do not display a complete physical address cannot be accepted as proof of address, even if they are valid government-issued identification. Handwritten documents, expired government-issued identification, and non-government documents older than 3 months are not acceptable.",
      example:
        "A clear color scan or PDF of a valid national ID card, driver's license, passport, or residence permit showing the customer's full name and complete physical address. Government-issued identification does not need to have been issued within the past 3 months, provided it remains valid and unexpired. Alternatively, a PDF of the latest invoice from the customer's current telecommunications provider, addressed to the end user at their registered physical address, with an issue date within the past 90 days. An electricity, water, gas, internet, or landline telephone bill, bank statement, or insurance policy document displaying the customer's full name, complete physical address, and an issue date within the past 90 days is also acceptable.",
      acceptance: {},
    },
    {
      id: 'c34075fd-dde8-4e5d-b2d1-73155062e77a',
      name: 'Business Use Case Description (with Sub-Allocation Disclosure)',
      type: 'textual',
      description:
        "A free-text description, in English, explaining how the phone number will be used in the customer's business operations. The description must (1) name the business or end customer, (2) describe the specific calling activity (e.g., inbound customer support, outbound sales, two-factor authentication, IVR, conferencing), and (3) explicitly state whether the number will be sub-allocated to a third party. Sub-allocation means re-assigning or sub-licensing the number to another business or end user. If sub-allocation applies, the customer must disclose it and describe the arrangement: where the number is sub-allocated to a single, specific third party, name that party and describe their use case; where it is sub-allocated across multiple end-customers (e.g. a reseller or platform serving many customers), naming every end-customer is NOT required — disclosing that sub-allocation occurs and describing the nature of the arrangement (the type of end-customers and how they use the numbers) is sufficient. Vague responses such as 'business use' or 'voice services' on their own are not acceptable.",
      example:
        "Example A (no sub-allocation): 'This number will be used as the main inbound customer service line for Bloom & Petal Florist, a retail flower shop in Madrid, and will not be sub-allocated to any third party.' Example B (with sub-allocation): 'This number will be sub-allocated to Acme Healthcare Ltd. for use as their appointment reminder outbound dialing line.'",
      acceptance: {},
    },
    {
      id: 'c5709e7c-5d7a-4dd7-aabb-79448f9304d9',
      name: 'Worldwide Physical Address',
      type: 'address',
      description:
        "A valid, real-world physical address located anywhere in the world. Must include a street or premises identifier (a street name — with a house/building number where the country's addressing uses one, or a named building/estate/unit), postal code (where applicable), city, region or province (where applicable), and country. The address must correspond to a validated, deliverable physical location (e.g. as enriched via address validation in the Telnyx system). P.O. boxes, virtual office addresses, and mailbox-only services may not be acceptable depending on the order's downstream country requirements; a deliverable physical location is preferred.",
      example:
        '123 Main St, Brooklyn, NY 11217, US. Or: 60 Holborn Viaduct, London EC1A 2FD, United Kingdom. The address can be in any country in the world but must be a real, deliverable physical location.',
      acceptance: {},
    },
  ],
  'FR:local': [
    {
      id: '2708e569-696a-4fc7-9305-5fdb3eb9c7dd',
      name: 'Contact Information (Name, Business Name, Phone Number)',
      type: 'textual',
      description:
        "Contact information for the business or end user, including: (1) the name of the contact person (full given name and family name), (2) the business name when the end user is a business (registered legal name where applicable; may be omitted or stated as 'N/A' for individual end users), and (3) one or more contact phone numbers where the business or end user can be reached. Contact person name and at least one phone number are mandatory; business name is required only when the end user is a business entity. Phone numbers should be in international E.164 format where possible.",
      example:
        'Contact: Maria García López | Business: Bloom & Petal Florist Ltd. | Phone: +34 612 345 678. For individual end users: Contact: John Smith | Business: N/A | Phone: +1 (555) 123-4567.',
      acceptance: {},
    },
    {
      id: '6f9a47f5-da93-4e7b-91ab-02e38b596d70',
      name: 'Local Government-Issued ID/Passport Copy or Local Company Registration Certificate',
      type: 'document',
      description:
        "Identity documentation, with the required document depending on whether the number will be registered to a company or to a person. For NUMBERS REGISTERED TO A COMPANY: an official company/business registration certificate issued by a government authority or registry is required — this includes a certificate of incorporation (e.g. Companies House, MCA/ROC) OR an equivalent official business- or tax-registration certificate (e.g. a GST/VAT registration certificate), provided it shows the company's legal name, a registration number, and a registered address. For NUMBERS REGISTERED TO A PERSON: a passport, ID, or driver's license copy is required. The submitted document must be a legible copy with text and security features readable; the company certificate must show legal name, registration number, and registered address; the passport, ID, or driver's license must show full name, photograph, document number, and a valid (unexpired) expiration date.",
      example:
        "For an individual end user with a Spanish phone number: a color scan of both sides of a Spanish DNI. For a business end user with a Spanish phone number: a copy of the company's registration certificate from the Spanish Registro Mercantil.",
      acceptance: {},
    },
    {
      id: 'b0075437-6966-4c79-ae8d-39e981e55ac7',
      name: 'Physical Address Within the Country of the Phone Number (National)',
      type: 'address',
      description:
        'A valid, real-world physical address located in the same country as the phone number being purchased. The address must include street name and number, postal or ZIP code, city, region or province (where applicable), and country. The address does not need to match the specific city or area code of the number; any address within the national borders is acceptable. P.O. boxes, virtual office addresses, mailbox-only services, and addresses outside the country of the phone number are not acceptable. The address should match the address shown on supporting identity or business registration documents where those are also required.',
      example:
        'For a Spanish phone number: Calle de Alcalá 42, 28014 Madrid, Spain. For a German phone number: Friedrichstraße 123, 10117 Berlin, Germany. The address must be a deliverable physical location, not a P.O. box or virtual mailbox.',
      acceptance: {},
    },
    {
      id: 'b0197fa1-c2fd-4500-9875-2c658b2396eb',
      name: 'Proof of Address (Recent Bill or Invoice)',
      type: 'document',
      description:
        "A document evidencing the customer's physical address. Acceptable documents include government-issued identification, official government documents, utility bills, telecommunications provider invoices, bank statements, insurance documents, and other recognized proof-of-address documents. Government-issued documents are not subject to the 3-month issue-date restriction. Acceptable government documents include national identity cards (ID cards), passports, driver's licenses, residence permits, government-issued residency cards, government-issued address certificates, tax notices, official government correspondence, and other government-issued documents confirming the customer's residential or registered business address. Government-issued identification documents with an expiration date must be valid and unexpired at the time of submission. Government correspondence and other official government documents without an expiration date may be accepted regardless of their issue date. Non-government documents must have been issued within the past 3 months (90 days) relative to submission. Acceptable non-government documents include utility bills (electricity, water, gas, internet, landline telephone), invoices from the customer's current telecommunications provider, bank statements, insurance policy documents, invoices from recognized service providers, and other official statements confirming the customer's physical address. All submitted documents must clearly display the full name of the individual or registered business name matching the order, the complete physical address (street, postal code, city, country), and the issuing authority or organization. Non-government documents must also display a verifiable issue date. Government-issued identification documents must display an expiration date where applicable. Documents that do not display a complete physical address cannot be accepted as proof of address, even if they are valid government-issued identification. Handwritten documents, expired government-issued identification, and non-government documents older than 3 months are not acceptable.",
      example:
        "A clear color scan or PDF of a valid national ID card, driver's license, passport, or residence permit showing the customer's full name and complete physical address. Government-issued identification does not need to have been issued within the past 3 months, provided it remains valid and unexpired. Alternatively, a PDF of the latest invoice from the customer's current telecommunications provider, addressed to the end user at their registered physical address, with an issue date within the past 90 days. An electricity, water, gas, internet, or landline telephone bill, bank statement, or insurance policy document displaying the customer's full name, complete physical address, and an issue date within the past 90 days is also acceptable.",
      acceptance: {},
    },
  ],
  'AU:local': [
    {
      id: '0e84f7f9-d195-4d02-9873-9ac4b99c276d',
      name: 'Address (National)',
      type: 'address',
      description:
        'A valid, real-world physical address located in the same country as the phone number being purchased. The address must include street name and number, postal or ZIP code, city, region or province (where applicable), and country. The address does not need to match the specific city or area code of the number; any address within the national borders is acceptable. P.O. boxes, virtual office addresses, mailbox-only services, and addresses outside the country of the phone number are not acceptable. The address should match the address shown on supporting identity or business registration documents where those are also required.',
      example:
        'For a Spanish phone number: Calle de Alcalá 42, 28014 Madrid, Spain. For a German phone number: Friedrichstraße 123, 10117 Berlin, Germany. The address must be a deliverable physical location, not a P.O. box or virtual mailbox.',
      acceptance: {},
    },
    {
      id: '2708e569-696a-4fc7-9305-5fdb3eb9c7dd',
      name: 'Contact Information (Name, Business Name, Phone Number)',
      type: 'textual',
      description:
        "Contact information for the business or end user, including: (1) the name of the contact person (full given name and family name), (2) the business name when the end user is a business (registered legal name where applicable; may be omitted or stated as 'N/A' for individual end users), and (3) one or more contact phone numbers where the business or end user can be reached. Contact person name and at least one phone number are mandatory; business name is required only when the end user is a business entity. Phone numbers should be in international E.164 format where possible.",
      example:
        'Contact: Maria García López | Business: Bloom & Petal Florist Ltd. | Phone: +34 612 345 678. For individual end users: Contact: John Smith | Business: N/A | Phone: +1 (555) 123-4567.',
      acceptance: {},
    },
    {
      id: '6d3e2643-efaa-4bd3-8c31-77b6cda1d6a2',
      name: 'Proof of Address (Local), with Local Activity Evidence',
      type: 'document',
      description:
        'Provide a document dated within the past 3 months that shows the supplied local service address in the country of the phone number. Accepted documents include bank statements, government letters, tax letters, invoices, bills, utility bills, or other official documents that verify the end user’s local address. The document must show the individual’s name for personal end users, or the business name for business end users. Bank statements are an acceptable form of address verification when they show the required name, local service address, issuer, and date within the past 3 months. Leases, rental agreements, or other documents with occupancy or contract terms are not accepted.',
      example:
        'A recent bank statement, government letter, tax notice, invoice, bill, or utility bill showing the individual’s name or business name and the supplied local service address, dated within the past 90 days.',
      acceptance: {},
    },
  ],
  'AU:mobile': [
    {
      id: '0ba49bfa-8a0b-4e38-95ba-f1291507fad4',
      name: 'Proof of Address (National), Recent Utility Bill or Invoice',
      type: 'document',
      description:
        "A document evidencing the customer's physical address within the same country as the phone number being purchased. Acceptable documents include government-issued identification, official government documents, utility bills, bank statements, insurance documents, invoices, and other recognized proof-of-address documents. Government-issued documents are not subject to the 3-month issue-date restriction. Acceptable government documents include national identity cards (ID cards), passports, driver's licenses, residence permits, government-issued residency cards, government-issued address certificates, tax notices, official government correspondence, and other government-issued documents confirming the customer's residential or registered business address. Government-issued identification documents with an expiration date must be valid and unexpired at the time of submission. Official government documents without an expiration date may be accepted regardless of their issue date. Non-government documents must have been issued within the past 3 months (90 days) relative to submission. Acceptable non-government documents include utility bills (electricity, water, gas, internet, landline telephone), bank statements, insurance documents, invoices from recognized service providers, and other official financial or service statements confirming the customer's physical address. All submitted documents must clearly display the full name of the individual or registered business name, complete physical address (street, postal code, city, country), and issuing authority or organization. Non-government documents must display a verifiable issue date. Government-issued identification documents must display an expiration date where applicable. The physical address displayed on the document MUST be located in the same country as the phone number being purchased. This is a national proof-of-address requirement, and documents showing an address in another country are not acceptable. Documents that do not display a complete physical address cannot be accepted as proof of address, even if they are valid government-issued identification. Documents must be submitted as a PDF or clear color scan. Handwritten documents, expired government-issued identification, and non-government documents older than 3 months are not acceptable.",
      example:
        "A clear color scan or PDF of a valid Spanish national identity card, driver's license, passport, residence permit, or other official government document showing the customer's full name and complete Spanish residential address for a Spain phone number order. Government-issued documents do not need to have been issued within the past 3 months, provided any applicable expiration date has not passed. Alternatively, a PDF of an Iberdrola electricity bill issued within the past 90 days, addressed to the customer at a Spanish residential address for a Spain phone number order. The bill must display the customer's full name, complete physical address, issuer information, and billing date. A bank statement, insurance document, or recognized service provider invoice issued within the past 90 days and showing the customer's full name and complete physical address in the same country as the phone number is also acceptable.",
      acceptance: {},
    },
    {
      id: '2708e569-696a-4fc7-9305-5fdb3eb9c7dd',
      name: 'Contact Information (Name, Business Name, Phone Number)',
      type: 'textual',
      description:
        "Contact information for the business or end user, including: (1) the name of the contact person (full given name and family name), (2) the business name when the end user is a business (registered legal name where applicable; may be omitted or stated as 'N/A' for individual end users), and (3) one or more contact phone numbers where the business or end user can be reached. Contact person name and at least one phone number are mandatory; business name is required only when the end user is a business entity. Phone numbers should be in international E.164 format where possible.",
      example:
        'Contact: Maria García López | Business: Bloom & Petal Florist Ltd. | Phone: +34 612 345 678. For individual end users: Contact: John Smith | Business: N/A | Phone: +1 (555) 123-4567.',
      acceptance: {},
    },
    {
      id: '7a87458a-bf6f-473b-90c0-a947c89f49c7',
      name: 'List of In-Service Australian Mobile Numbers (Purchaser Disclosure)',
      type: 'textual',
      description:
        "A list of all other activated prepaid mobile carriage services (Australian mobile numbers) currently supplied to the same Purchaser, as required by Australian regulations. If the Purchaser has no other in-service prepaid Australian mobile numbers, the response should clearly state 'None'. Numbers must be in international E.164 format starting with +61 followed by 9 digits. Australian mobile numbers begin with +614.",
      example:
        "+61412345678, +61423456789, +61434567890. Or, if the Purchaser has no other in-service AU mobile numbers: 'None'. Numbers must be in +61 international format.",
      acceptance: {},
    },
    {
      id: 'aa165cb1-e89d-4e75-b4be-c03669382c32',
      name: 'Purchaser or Service Activator Confirmation (AU Mobile)',
      type: 'textual',
      description:
        'Confirmation, required by Australian regulations, of whether the end user is the Purchaser or the Service Activator of the prepaid mobile carriage service. PURCHASER means the individual who pays for the service during the sale transaction (or, where a carriage service provider extends a free invitation, the person who accepts the invitation). SERVICE ACTIVATOR means the person who requests activation of a prepaid mobile carriage service from the offering carriage service provider. The submitted value must clearly indicate one of the two roles.',
      example:
        "Purchaser (the individual who paid for the prepaid SIM at the point of sale). Or: Service Activator (the individual who activated the prepaid service via the carrier's portal or activation line).",
      acceptance: {},
    },
    {
      id: 'b0075437-6966-4c79-ae8d-39e981e55ac7',
      name: 'Physical Address Within the Country of the Phone Number (National)',
      type: 'address',
      description:
        'A valid, real-world physical address located in the same country as the phone number being purchased. The address must include street name and number, postal or ZIP code, city, region or province (where applicable), and country. The address does not need to match the specific city or area code of the number; any address within the national borders is acceptable. P.O. boxes, virtual office addresses, mailbox-only services, and addresses outside the country of the phone number are not acceptable. The address should match the address shown on supporting identity or business registration documents where those are also required.',
      example:
        'For a Spanish phone number: Calle de Alcalá 42, 28014 Madrid, Spain. For a German phone number: Friedrichstraße 123, 10117 Berlin, Germany. The address must be a deliverable physical location, not a P.O. box or virtual mailbox.',
      acceptance: {},
    },
    {
      id: 'b7c72fb8-fa08-4529-aaf6-b9117d3f3698',
      name: 'Australian Mobile ID Verification (Onfido Process)',
      type: 'action',
      description:
        "An identity verification process required for Australian Mobile DIDs, conducted via Telnyx's partner Onfido. The customer (or Telnyx on the customer's behalf) generates a unique verification link and shares it with the end user. The end user accesses Onfido's secure portal via the link, uploads government-issued identification documents, and completes a real-time selfie/liveness check. The Telnyx team reviews the verification result; if Onfido approves and the documents pass review, this requirement is marked complete. This is an action-type requirement: no document is uploaded directly by the customer; the verification is completed via the Onfido flow.",
      example:
        'Generate an Onfido verification link via Telnyx and provide it to the end user. The end user uploads their Australian government-issued ID and completes a liveness selfie. The verification status updates automatically once Onfido completes its checks and the Telnyx team reviews the result.',
      acceptance: {},
    },
    {
      id: 'd341dbfb-ef9d-41d8-bb40-247a1347c6f7',
      name: 'End User Date of Birth (ISO 8601 Format)',
      type: 'textual',
      description:
        "The end user's full date of birth, submitted in ISO 8601 format (YYYY-MM-DD). The value must be a real calendar date, must indicate the person is at least 18 years old as of the submission date, and must match the date of birth shown on any accompanying identity document. Future dates and dates implying the person is a minor are not acceptable.",
      example:
        "2002-06-15 (June 15, 2002). The format must be exactly four-digit year, two-digit month, two-digit day, separated by hyphens. Formats such as 06/15/2002, 15-06-2002, or 'June 15 2002' are not acceptable.",
      acceptance: {
        regex: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',
      },
    },
  ],
  'ZA:local': [
    {
      id: '2708e569-696a-4fc7-9305-5fdb3eb9c7dd',
      name: 'Contact Information (Name, Business Name, Phone Number)',
      type: 'textual',
      description:
        "Contact information for the business or end user, including: (1) the name of the contact person (full given name and family name), (2) the business name when the end user is a business (registered legal name where applicable; may be omitted or stated as 'N/A' for individual end users), and (3) one or more contact phone numbers where the business or end user can be reached. Contact person name and at least one phone number are mandatory; business name is required only when the end user is a business entity. Phone numbers should be in international E.164 format where possible.",
      example:
        'Contact: Maria García López | Business: Bloom & Petal Florist Ltd. | Phone: +34 612 345 678. For individual end users: Contact: John Smith | Business: N/A | Phone: +1 (555) 123-4567.',
      acceptance: {},
    },
    {
      id: 'a7d9a3a3-70ed-4cb4-821b-b94e8ea6dc9b',
      name: 'Address Matching the DID Area Code (Geographic Match)',
      type: 'address',
      description:
        "A physical address that matches the geographic area covered by the phone number's area code, resolving to a specific, deliverable premises. The address must identify a single premises by any sufficient means — a street with a house/building number, a street with a building or house name, a street with a unit/floor/suite, or a postal code that is unique to one premises (for example an Irish Eircode) — together with the city/region and country. A street number is not mandatory where the address is otherwise specific to one premises; many countries' addresses legitimately have no street number. A broad/area postal code that covers many premises does not by itself make the address specific. The city/region must fall within the geographic area assigned to the DID's area code; addresses outside that region are not acceptable for this requirement (a broader, national-level address requirement must be selected instead if the customer cannot provide a matching local address).",
      example:
        "311 W Superior St, Chicago, IL 60654 (matches Chicago area code 312). For a +44 20 (Greater London) DID: an address within Greater London such as '60 Holborn Viaduct, London EC1A 2FD'. The address must lie within the area code's geographic boundaries.",
      acceptance: {},
    },
    {
      id: 'b0197fa1-c2fd-4500-9875-2c658b2396eb',
      name: 'Proof of Address (Recent Bill or Invoice)',
      type: 'document',
      description:
        "A document evidencing the customer's physical address. Acceptable documents include government-issued identification, official government documents, utility bills, telecommunications provider invoices, bank statements, insurance documents, and other recognized proof-of-address documents. Government-issued documents are not subject to the 3-month issue-date restriction. Acceptable government documents include national identity cards (ID cards), passports, driver's licenses, residence permits, government-issued residency cards, government-issued address certificates, tax notices, official government correspondence, and other government-issued documents confirming the customer's residential or registered business address. Government-issued identification documents with an expiration date must be valid and unexpired at the time of submission. Government correspondence and other official government documents without an expiration date may be accepted regardless of their issue date. Non-government documents must have been issued within the past 3 months (90 days) relative to submission. Acceptable non-government documents include utility bills (electricity, water, gas, internet, landline telephone), invoices from the customer's current telecommunications provider, bank statements, insurance policy documents, invoices from recognized service providers, and other official statements confirming the customer's physical address. All submitted documents must clearly display the full name of the individual or registered business name matching the order, the complete physical address (street, postal code, city, country), and the issuing authority or organization. Non-government documents must also display a verifiable issue date. Government-issued identification documents must display an expiration date where applicable. Documents that do not display a complete physical address cannot be accepted as proof of address, even if they are valid government-issued identification. Handwritten documents, expired government-issued identification, and non-government documents older than 3 months are not acceptable.",
      example:
        "A clear color scan or PDF of a valid national ID card, driver's license, passport, or residence permit showing the customer's full name and complete physical address. Government-issued identification does not need to have been issued within the past 3 months, provided it remains valid and unexpired. Alternatively, a PDF of the latest invoice from the customer's current telecommunications provider, addressed to the end user at their registered physical address, with an issue date within the past 90 days. An electricity, water, gas, internet, or landline telephone bill, bank statement, or insurance policy document displaying the customer's full name, complete physical address, and an issue date within the past 90 days is also acceptable.",
      acceptance: {},
    },
    {
      id: 'ed83a208-96d1-46c4-907d-9c98a56cb4ba',
      name: 'South African Passport or ID Copy',
      type: 'document',
      description:
        "A clear color copy of a valid, unexpired South African ID document or passport belonging to the end user (for personal accounts) or the authorized representative (for business accounts). For South African ID books, all relevant pages must be provided; for ID smart cards, both front and back; for passports, the biographical data page. The document must clearly show the holder's full name, photograph, ID number (13-digit RSA ID number for South African citizens) or passport number, date of birth, and expiration date. South African-issued documents only; foreign passports are not acceptable for this requirement.",
      example:
        'A color scan of both sides of a South African green ID smart card showing the 13-digit RSA ID number (e.g., 8001015009087), full name, photograph, date of birth, and citizenship status; or the biographical data page of a South African passport.',
      acceptance: {},
    },
    {
      id: 'f39fbfaa-336d-40d9-bbc4-21082446ed07',
      name: 'Company Registration Certificate (Business Use Only)',
      type: 'document',
      description:
        'An official company registration or incorporation certificate issued by the relevant government registry. Required for business end users only. The document must contain key company information including the registered legal name (matching the order), the unique registration or incorporation number, the date of registration, the registered business address, the legal form, and the issuing authority. Submitted as a clear color scan or original PDF in the local language or English. Should be dated within the past 3 months unless a different timeframe applies at the country level.',
      example:
        "A Companies House Certificate of Incorporation (UK), a Handelsregisterauszug (Germany), an Extrait Kbis (France), or a U.S. Secretary of State Certificate of Incorporation, showing the company's legal name, registration number, registration date, registered office address, and legal form.",
      acceptance: {},
    },
  ],
  'JP:national': [
    {
      id: '0e84f7f9-d195-4d02-9873-9ac4b99c276d',
      name: 'Address (National)',
      type: 'address',
      description:
        'A valid, real-world physical address located in the same country as the phone number being purchased. The address must include street name and number, postal or ZIP code, city, region or province (where applicable), and country. The address does not need to match the specific city or area code of the number; any address within the national borders is acceptable. P.O. boxes, virtual office addresses, mailbox-only services, and addresses outside the country of the phone number are not acceptable. The address should match the address shown on supporting identity or business registration documents where those are also required.',
      example:
        'For a Spanish phone number: Calle de Alcalá 42, 28014 Madrid, Spain. For a German phone number: Friedrichstraße 123, 10117 Berlin, Germany. The address must be a deliverable physical location, not a P.O. box or virtual mailbox.',
      acceptance: {},
    },
    {
      id: '2708e569-696a-4fc7-9305-5fdb3eb9c7dd',
      name: 'Contact Information (Name, Business Name, Phone Number)',
      type: 'textual',
      description:
        "Contact information for the business or end user, including: (1) the name of the contact person (full given name and family name), (2) the business name when the end user is a business (registered legal name where applicable; may be omitted or stated as 'N/A' for individual end users), and (3) one or more contact phone numbers where the business or end user can be reached. Contact person name and at least one phone number are mandatory; business name is required only when the end user is a business entity. Phone numbers should be in international E.164 format where possible.",
      example:
        'Contact: Maria García López | Business: Bloom & Petal Florist Ltd. | Phone: +34 612 345 678. For individual end users: Contact: John Smith | Business: N/A | Phone: +1 (555) 123-4567.',
      acceptance: {},
    },
    {
      id: 'c8da9635-d371-468b-b617-7eb27e30241d',
      name: 'Certificate of Contractor or Certificate of Person in Charge',
      type: 'document',
      description:
        'A clear and legible document must be provided to verify either the contractor’s business registration for business use or the identity of the individual designated as the person in charge for personal use. For business use, the contractor must provide a Certificate of Contractor in the form of either a Company Registered Matters certificate or a Certificate of Company Seal Registration dated within the last three months. If the person in charge is not clearly authorized through the contractor certificate alone, a supplemental Certificate of Authority must also be provided in the form of a Power of Attorney. The Power of Attorney must include the name and seal of the corporation’s representative and must clearly authorize the named person in charge to act on behalf of the corporation for this order. The company name shown on the contractor certificate must match the legal entity named on the order. For personal use, a Certificate of Person in Charge must be provided in the form of a clear color copy of a valid identity document belonging to the individual designated as the person in charge for this order. Acceptable documents include a local driver’s license with both the front and back sides together with a driving history certificate, a My Number Card showing the front side only, a Japanese passport, a health insurance card with the basic pension number and insurance number redacted, a National Pension Handbook, a Maternal and Child Health Handbook, a Seal Registration Certificate, a Basic Resident Registration Card, a Residence Card, a Special Permanent Resident Certificate, or a Certificate of Residence with the personal number, also known as My Number, redacted. Residence Cards, Special Permanent Resident Certificates, and Certificates of Residence must have been issued within the last three months where applicable. The name shown on the personal document must match the person in charge listed on the order. All documents must be current, valid, complete, and clearly legible. Incomplete documents, expired certificates, missing required seals, improperly redacted documents, or documents that do not clearly verify the required business registration, authority, or personal identity are not acceptable.',
      example:
        'For business use, a Company Registered Matters certificate showing the contractor’s legal company name and registration details, or a Certificate of Company Seal Registration issued within the last three months, may be provided. If supplemental authority is required, the upload should also include a Power of Attorney naming the person in charge and bearing the name and seal of the corporation’s representative. For personal use, acceptable examples include a color scan of the front and back of a valid Japanese driver’s license accompanied by a driving history certificate, the front side of a My Number Card, a valid Japanese passport, a Health Insurance Card with the insurance number and pension number redacted, a Residence Card issued within the last three months, or a Certificate of Residence with the personal number redacted. The submitted document must correspond to the order type and must match the entity or person in charge listed on the order.',
      acceptance: {},
    },
    {
      id: 'db3ff258-8749-4e42-8c15-d8f5329de50e',
      name: 'Japan Proof of Address',
      type: 'document',
      description:
        'A clear copy of an acceptable proof of address document must be provided when the address shown on the contractor’s company certificate differs from the current business address or place of use, or when the address shown on the certificate of the person in charge differs from their current address, or when the current address is not listed on the primary identity or company documentation. For contractor address verification, acceptable supplemental documents include receipts for national or local taxes, a Certificate of Tax Payment, receipts for social insurance premiums, or a certificate or receipt for utility bills such as electricity, city gas, water, or landline phone service. Tax, social insurance, and similar official receipts or certificates must be stamped and dated within 3 months. For person-in-charge address verification, acceptable supplemental documents include utility bill receipts for electricity, city gas, water, or landline phone service, a Certificate of Tax Payment stamped and dated within 3 months, or a receipt for social insurance premiums stamped and dated within 3 months. Any document with an expiration date must be valid and unexpired at the time of submission. Any document without an expiration date must have been issued within 3 months of the submission date. The document must clearly show the relevant individual or company name, the current address being verified, the document type or issuing authority, and the issue date, receipt date, or billing date. A Power of Attorney is not required when the name and address of the person in charge of the application match the registered representative name and address shown in the Company Registered Matters document.',
      example:
        'A stamped receipt for national or local taxes issued within the last 3 months showing the contractor’s legal company name and current business address; or a recent electricity, city gas, water, or landline phone bill showing the person in charge’s full legal name and current residential address. If the document has an expiration date, the expiration date must be in the future. If the document does not have an expiration date, the issue, receipt, or billing date must be within 3 months of the submission date.',
      acceptance: {},
    },
  ],
  'DK:mobile': [
    {
      id: '2708e569-696a-4fc7-9305-5fdb3eb9c7dd',
      name: 'Contact Information (Name, Business Name, Phone Number)',
      type: 'textual',
      description:
        "Contact information for the business or end user, including: (1) the name of the contact person (full given name and family name), (2) the business name when the end user is a business (registered   legal name where applicable; may be omitted or stated as 'N/A' for individual end users), and (3) one or more contact phone numbers where the business or end user can be reached. Contact person name and at least one phone number are mandatory; business name is required only when the end user is a business entity. Phone numbers should be in international E.164 format where possible.",
      example:
        'Contact: Maria García López | Business: Bloom & Petal Florist Ltd. | Phone: +34 612 345 678. For individual end users: Contact: John Smith | Business: N/A | Phone: +1 (555) 123-4567.',
      acceptance: {},
    },
    {
      id: '3b64428a-1bb8-4bdf-810a-6252dcc22a49',
      name: 'Service Usage Description',
      type: 'textual',
      description:
        "A free-text description of how the phone number will be used. The description must be specific enough to identify the calling activity (e.g., inbound customer support, outbound sales, two-factor authentication, IVR, conferencing, voice broadcasting). Generic responses such as 'business use', 'voice service', or 'phone calls' are not acceptable; a specific activity must be named.",
      example:
        "This number will be used as an outbound dialer for an appointment-reminder service serving dental clinics in Madrid. Or: This number will receive inbound technical support calls for a SaaS product. Vague descriptions such as 'voice usage' are not acceptable.",
      acceptance: {},
    },
    {
      id: 'c5709e7c-5d7a-4dd7-aabb-79448f9304d9',
      name: 'Worldwide Physical Address',
      type: 'address',
      description:
        "A valid, real-world physical address located anywhere in the world. Must include a street or premises identifier (a street name — with a house/building number where the country's addressing uses one, or a named building/estate/unit), postal code (where applicable), city, region or province (where applicable), and country. The address must correspond to a validated, deliverable physical location (e.g. as enriched via address validation in the Telnyx system). P.O. boxes, virtual office addresses, and mailbox-only services may not be acceptable depending on the order's downstream country requirements; a deliverable physical location is preferred.",
      example:
        '123 Main St, Brooklyn, NY 11217, US. Or: 60 Holborn Viaduct, London EC1A 2FD, United Kingdom. The address can be in any country in the world but must be a real, deliverable physical location.',
      acceptance: {},
    },
  ],
  'PK:local': [
    {
      id: '23e3fdca-e8fb-47de-9b62-1800e4a0dce5',
      name: 'Recently Signed Letter of Intent (LOI) Within 1 Month',
      type: 'document',
      description:
        "A signed Letter of Intent (LOI) executed by the end user or their authorized representative within 1 month of the order being placed. The LOI must clearly state the customer's intent to obtain or port the phone number(s), must list the specific numbers covered, and must bear the signing date and the authorized signature. LOIs older than 1 month from the date of the order are not acceptable; a fresh LOI must be obtained.",
      example:
        "A PDF Letter of Intent signed by the authorized representative within the past 30 days, listing the phone numbers being requested or ported, the customer's legal name, the signing date, and the representative's signature.",
      acceptance: {},
    },
    {
      id: '2708e569-696a-4fc7-9305-5fdb3eb9c7dd',
      name: 'Contact Information (Name, Business Name, Phone Number)',
      type: 'textual',
      description:
        "Contact information for the business or end user, including: (1) the name of the contact person (full given name and family name), (2) the business name when the end user is a business (registered   legal name where applicable; may be omitted or stated as 'N/A' for individual end users), and (3) one or more contact phone numbers where the business or end user can be reached. Contact person name and at least one phone number are mandatory; business name is required only when the end user is a business entity. Phone numbers should be in international E.164 format where possible.",
      example:
        'Contact: Maria García López | Business: Bloom & Petal Florist Ltd. | Phone: +34 612 345 678. For individual end users: Contact: John Smith | Business: N/A | Phone: +1 (555) 123-4567.',
      acceptance: {},
    },
    {
      id: '97989f9e-52a3-4af9-b7e3-2b6c13b2f465',
      name: 'Recent Proof of Address (Worldwide), Within 3 Months',
      type: 'document',
      description:
        "A document evidencing the customer's physical address, located in any country worldwide. This requirement does not impose a country match between the address and the phone number. Acceptable government-issued documents include national identity cards, passports, driver's licenses, residence permits, government-issued residency cards, government-issued address certificates, tax notices, official government correspondence, and other government-issued documents confirming the customer's residential or registered business address. Government-issued documents are not required to have been issued within the past 3 months. However, government-issued identification documents with an expiration date must be valid and unexpired at the time of submission. Acceptable non-government documents include utility bills (electricity, water, gas, internet, landline telephone), bank statements, financial institution statements, insurance documents, invoices from recognized service providers, and other official financial or service statements confirming the customer's physical address. These documents must have been issued within the past 3 months (90 days) relative to submission. All submitted documents must clearly display the full name of the individual or registered business name, complete physical address, and issuing authority or organization. Non-government documents must display a verifiable issue date. Government-issued identification documents must display an expiration date when applicable. Documents that do not display a physical address cannot be accepted as proof of address, even if they are valid government-issued identification. Handwritten documents, expired identification documents, and non-government documents older than 3 months are not acceptable.",
      example:
        "A clear color scan or PDF of a valid national ID card, driver's license, passport, or residence permit showing the customer's full name and complete physical address. Government-issued identification does not need to have been issued within the past 3 months, provided it remains valid.  Alternatively, a PDF of a utility bill, bank statement, insurance document, or service provider invoice showing the customer's full name, physical address, and an issue date within the past 90 days.",
      acceptance: {},
    },
    {
      id: 'c5709e7c-5d7a-4dd7-aabb-79448f9304d9',
      name: 'Worldwide Physical Address',
      type: 'address',
      description:
        "A valid, real-world physical address located anywhere in the world. Must include a street or premises identifier (a street name — with a house/building number where the country's addressing uses one, or a named building/estate/unit), postal code (where applicable), city, region or province (where applicable), and country. The address must correspond to a validated, deliverable physical location (e.g. as enriched via address validation in the Telnyx system). P.O. boxes, virtual office addresses, and mailbox-only services may not be acceptable depending on the order's downstream country requirements; a deliverable physical location is preferred.",
      example:
        '123 Main St, Brooklyn, NY 11217, US. Or: 60 Holborn Viaduct, London EC1A 2FD, United Kingdom. The address can be in any country in the world but must be a real, deliverable physical location.',
      acceptance: {},
    },
  ],
  'SV:local': [
    {
      id: '7d23d206-1d97-4dfd-b6a8-d11c259cdb3b',
      name: 'Traffic Forecast (Minutes per Month)',
      type: 'textual',
      description:
        "A forecast of the expected calling traffic on the phone number(s), expressed in total minutes of voice traffic per month. Required for capacity planning and regulatory compliance in some jurisdictions. The submitted value should be a numeric estimate (or range) representing the customer's anticipated monthly traffic. Whether the traffic is primarily inbound or outbound should be specified if known. Generic responses such as 'low', 'high', or 'unsure' are not acceptable; a numeric estimate is required.",
      example:
        'Approximately 5,000 minutes per month (mostly inbound customer support traffic). Or: 50,000 to 100,000 minutes per month (split roughly 30% inbound / 70% outbound).',
      acceptance: {},
    },
  ],
}
