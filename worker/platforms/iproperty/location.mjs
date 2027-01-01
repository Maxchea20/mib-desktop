/*
|--------------------------------------------------------------------------
| iPROPERTY PRO - LOCATION
|--------------------------------------------------------------------------
|
| Handles:
|
| 1. Property name
| 2. Enter manually
| 3. Property type
| 4. Property sub type
| 5. Property unit type
| 6. State
| 7. City
| 8. Township
| 9. Postal code
| 10. Tenure
| 11. Title type
| 12. Click Next
|
|--------------------------------------------------------------------------
*/

import { hasUnitType, typeOnIproperty } from "./choices.mjs";

const PAGE_WAIT_MS = 1000;

const ELEMENT_TIMEOUT = 15000;

const ENTER_MANUALLY_TIMEOUT = 10000;


/*
|--------------------------------------------------------------------------
| FIND VISIBLE ELEMENT
|--------------------------------------------------------------------------
*/

async function findVisible(
  locators,
  timeout = ELEMENT_TIMEOUT
) {
  const startTime = Date.now();

  while (
    Date.now() - startTime <
    timeout
  ) {
    for (
      const locator of locators
    ) {
      const count =
        await locator
          .count()
          .catch(() => 0);

      for (
        let i = 0;
        i < count;
        i++
      ) {
        const element =
          locator.nth(i);

        const visible =
          await element
            .isVisible()
            .catch(
              () => false
            );

        if (visible) {
          return element;
        }
      }
    }

    await new Promise(
      (resolve) =>
        setTimeout(
          resolve,
          300
        )
    );
  }

  return null;
}


/*
|--------------------------------------------------------------------------
| WAIT FOR LOCATION PAGE
|--------------------------------------------------------------------------
*/

async function waitForLocationPage(
  page
) {
  console.log(
    "Waiting for iProperty Location page..."
  );

  const propertyName =
    await findVisible(
      [
        page.locator(
          'input[placeholder="Search by property name"]'
        ),

        page.getByText(
          "Property name",
          {
            exact: true,
          }
        ),
      ],
      15000
    );

  if (!propertyName) {
    throw new Error(
      "iProperty Location page did not appear."
    );
  }

  console.log(
    "✅ iProperty Location page detected."
  );
}


/*
|--------------------------------------------------------------------------
| ENTER PROPERTY NAME
|--------------------------------------------------------------------------
*/

async function enterPropertyName(
  page,
  propertyName
) {
  console.log("");

  console.log(
    "Entering property name:",
    propertyName
  );

  const input =
    await findVisible(
      [
        page.locator(
          'input[placeholder="Search by property name"]'
        ),
      ],
      15000
    );

  if (!input) {
    throw new Error(
      "Could not find iProperty property name input."
    );
  }

  await input.click();

  await input.fill(
    propertyName
  );

  console.log(
    "✅ Property name entered."
  );

  await page.waitForTimeout(
    1500
  );
}


/*
|--------------------------------------------------------------------------
| CLICK ENTER MANUALLY
|--------------------------------------------------------------------------
*/

async function clickEnterManually(
  page
) {
  console.log(
    'Looking for "Enter manually"...'
  );

  const startTime =
    Date.now();

  let enterManually =
    null;

  while (
    Date.now() - startTime <
    ENTER_MANUALLY_TIMEOUT
  ) {
    enterManually =
      await findVisible(
        [
          page.getByText(
            "Enter manually",
            {
              exact: true,
            }
          ),

          page.getByText(
            /Enter manually/i
          ),

          page.locator(
            "text=Enter manually"
          ),
        ],
        1000
      );

    if (enterManually) {
      break;
    }

    console.log(
      'Waiting for "Enter manually"...'
    );

    await page.waitForTimeout(
      1000
    );
  }

  if (!enterManually) {
    throw new Error(
      'Could not find iProperty "Enter manually" option.'
    );
  }

  console.log(
    '✅ "Enter manually" found.'
  );

  await enterManually.scrollIntoViewIfNeeded();

  await enterManually.click();

  await page.waitForTimeout(
    1000
  );

  console.log(
    "✅ Manual location form opened."
  );
}


/*
|--------------------------------------------------------------------------
| FIND FIELD LABEL
|--------------------------------------------------------------------------
*/

async function findFieldLabel(
  page,
  label
) {
  const labelElement =
    await findVisible(
      [
        page.getByText(
          label,
          {
            exact: true,
          }
        ),

        page.locator(
          "label"
        ).filter({
          hasText:
            label,
        }),
      ],
      10000
    );

  if (!labelElement) {
    throw new Error(
      `Could not find field label: ${label}`
    );
  }

  return labelElement;
}


/*
|--------------------------------------------------------------------------
| FIND SELECT AN OPTION FOR FIELD
|--------------------------------------------------------------------------
*/

async function findSelectAnOptionForField(
  page,
  label
) {
  const fieldLabel =
    await findFieldLabel(
      page,
      label
    );

  console.log(
    `✅ ${label} label found.`
  );

  const parents = [
    fieldLabel.locator(
      "xpath=.."
    ),

    fieldLabel.locator(
      "xpath=../.."
    ),

    fieldLabel.locator(
      "xpath=../../.."
    ),

    fieldLabel.locator(
      "xpath=../../../.."
    ),

    fieldLabel.locator(
      "xpath=../../../../.."
    ),
  ];

  for (
    const parent of parents
  ) {
    const select =
      await findVisible(
        [
          parent.getByText(
            "Select an option",
            {
              exact: true,
            }
          ),

          parent.locator(
            ".hui-select__toggle"
          ),

          parent.getByRole(
            "button",
            {
              name:
                /Select an option/i,
            }
          ),

          parent.getByRole(
            "combobox"
          ),
        ],
        1500
      );

    if (select) {
      return select;
    }
  }

  const allSelects =
    page.getByText(
      "Select an option",
      {
        exact: true,
      }
    );

  const count =
    await allSelects
      .count()
      .catch(() => 0);

  if (count === 0) {
    throw new Error(
      `Could not find "Select an option" for field: ${label}`
    );
  }

  const labelBox =
    await fieldLabel
      .boundingBox()
      .catch(() => null);

  if (!labelBox) {
    throw new Error(
      `Could not determine position of field: ${label}`
    );
  }

  let bestElement =
    null;

  let bestDistance =
    Number.POSITIVE_INFINITY;

  for (
    let i = 0;
    i < count;
    i++
  ) {
    const candidate =
      allSelects.nth(i);

    const visible =
      await candidate
        .isVisible()
        .catch(
          () => false
        );

    if (!visible) {
      continue;
    }

    const candidateBox =
      await candidate
        .boundingBox()
        .catch(
          () => null
        );

    if (!candidateBox) {
      continue;
    }

    const vertical =
      candidateBox.y -
      labelBox.y;

    const horizontal =
      Math.abs(
        candidateBox.x -
        labelBox.x
      );

    const abovePenalty =
      vertical < -20
        ? 100000
        : 0;

    const distance =
      Math.abs(vertical) +
      horizontal * 0.25 +
      abovePenalty;

    if (
      distance <
      bestDistance
    ) {
      bestDistance =
        distance;

      bestElement =
        candidate;
    }
  }

  if (!bestElement) {
    throw new Error(
      `Could not find "Select an option" for field: ${label}`
    );
  }

  return bestElement;
}


/*
|--------------------------------------------------------------------------
| WAIT FOR OPEN DROPDOWN
|--------------------------------------------------------------------------
*/

async function waitForDropdownMenu(
  page
) {
  const startTime =
    Date.now();

  while (
    Date.now() - startTime <
    10000
  ) {
    const menu =
      await findVisible(
        [
          page.locator(
            ".hui-select__menu.show"
          ),

          page.locator(
            '[role="listbox"]'
          ),

          page.locator(
            ".hui-select__menu"
          ),
        ],
        1000
      );

    if (menu) {
      return menu;
    }

    await page.waitForTimeout(
      300
    );
  }

  return null;
}


/*
|--------------------------------------------------------------------------
| SELECT iPROPERTY DROPDOWN
|--------------------------------------------------------------------------
*/

async function selectIpropertyDropdown(
  page,
  label,
  option
) {
  if (
    option === undefined ||
    option === null ||
    option === ""
  ) {
    throw new Error(
      `No value supplied for iProperty field: ${label}`
    );
  }

  console.log("");

  console.log(
    `Selecting ${label}: ${option}`
  );

  const selectControl =
    await findSelectAnOptionForField(
      page,
      label
    );

  console.log(
    `✅ ${label} "Select an option" found.`
  );

  await selectControl.scrollIntoViewIfNeeded();

  await page.waitForTimeout(
    300
  );

  console.log(
    `🖱️ CLICKING ${label} -> Select an option`
  );

  await selectControl.click();

  console.log(
    `✅ ${label} "Select an option" clicked.`
  );

  console.log(
    `Waiting for ${label} menu to open...`
  );

  const menu =
    await waitForDropdownMenu(
      page
    );

  if (!menu) {
    throw new Error(
      `Dropdown menu did not open for field: ${label}`
    );
  }

  console.log(
    `✅ ${label} dropdown menu opened.`
  );

  console.log(
    `Looking for ${label} option: ${option}`
  );

  const optionElement =
    await findVisible(
      [
        menu.getByText(
          option,
          {
            exact: true,
          }
        ),

        page.getByRole(
          "option",
          {
            name:
              option,
            exact:
              true,
          }
        ),

        page.getByText(
          option,
          {
            exact: true,
          }
        ),
      ],
      10000
    );

  if (!optionElement) {
    throw new Error(
      `Could not find option "${option}" for field: ${label}`
    );
  }

  console.log(
    `✅ ${label} option found: ${option}`
  );

  await optionElement.scrollIntoViewIfNeeded();

  console.log(
    `🖱️ Clicking ${label} option: ${option}`
  );

  await optionElement.click();

  await page.waitForTimeout(
    PAGE_WAIT_MS
  );

  console.log(
    `✅ ${label} selected: ${option}`
  );
}


/*
|--------------------------------------------------------------------------
| PROPERTY TYPE
|--------------------------------------------------------------------------
*/

async function selectPropertyType(
  page,
  propertyType
) {
  await selectIpropertyDropdown(
    page,
    "Property type",
    propertyType
  );
}


/*
|--------------------------------------------------------------------------
| PROPERTY SUB TYPE
|--------------------------------------------------------------------------
*/

async function selectPropertySubType(
  page,
  propertySubType
) {
  await selectIpropertyDropdown(
    page,
    "Property sub type",
    propertySubType
  );
}


/*
|--------------------------------------------------------------------------
| UNIT TYPE APPLICABILITY
|--------------------------------------------------------------------------
|
| iProperty has no "Property unit type" step for land and hotels (choices.mjs).
| The form goes straight from Property sub type to State.
|
*/

function hasUnitTypeStep(listing) {
  return hasUnitType(typeOnIproperty(listing).sub);
}


/*
|--------------------------------------------------------------------------
| PROPERTY UNIT TYPE
|--------------------------------------------------------------------------
*/

async function selectPropertyUnitType(
  page,
  propertyUnitType
) {
  await selectIpropertyDropdown(
    page,
    "Property unit type",
    propertyUnitType
  );
}


/*
|--------------------------------------------------------------------------
| STATE
|--------------------------------------------------------------------------
*/

/*
| Picks exactly this value, or stops. iProperty does not allow the location to be changed after publishing, so
| a near match, the first suggestion or "My listing is not in any township" is never used in its place.
*/
async function pickExact(page, box, label, value) {
  const wanted = String(value ?? "").trim();
  if (!wanted) throw new Error(`Listing is missing ${label.toLowerCase()}.`);
  console.log(`Selecting ${label}:`, wanted);

  const input = page.locator(`[da-id="${box}"] input[role="combobox"]`).first();
  await input.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
  await input.scrollIntoViewIfNeeded();
  await input.click();
  await input.fill("");
  await input.fill(wanted);

  const options = page.locator('[role="option"]');
  const deadline = Date.now() + 10000;
  let found = -1;
  let seen = [];
  while (found < 0 && Date.now() < deadline) {
    await page.waitForTimeout(400);
    seen = (await options.allInnerTexts().catch(() => [])).map((t) => t.trim());
    found = exactOption(seen, wanted);
  }
  if (found < 0) {
    const near = seen.filter(Boolean).slice(0, 5);
    throw new Error(
      `iProperty has no ${label.toLowerCase()} called "${wanted}".${near.length ? ` It offers: ${near.join(", ")}.` : ""} Correct it on the listing's Edit page. Nothing was published.`
    );
  }
  await options.nth(found).click();
  await page.waitForTimeout(PAGE_WAIT_MS);

  const chosen = (await input.inputValue().catch(() => "")).trim();
  if (chosen.toLowerCase() !== wanted.toLowerCase()) {
    throw new Error(`iProperty shows "${chosen || "nothing"}" as the ${label.toLowerCase()} instead of "${wanted}". Nothing was published.`);
  }
  console.log(`✅ ${label} selected:`, chosen);
}

/** The position of the option that is exactly this word (capitals ignored), or -1. */
export function exactOption(options, wanted) {
  const norm = (t) => String(t).replace(/\s+/g, " ").trim().toLowerCase();
  return options.findIndex((t) => norm(t) === norm(wanted));
}

async function selectState(page, state) {
  await pickExact(page, "state-input-dropdown", "State", state);
}


/*
|--------------------------------------------------------------------------
| CITY
|--------------------------------------------------------------------------
*/

async function enterCity(page, city) {
  await pickExact(page, "city-input-dropdown", "City", city);
}


/*
|--------------------------------------------------------------------------
| TOWNSHIP
|--------------------------------------------------------------------------
|
| iProperty Township is a typeahead/combobox.
|
| MIB stores the township value in:
|
| listing.area
|
| If listing.area exists:
|   → type township
|   → select matching township suggestion
|
| If listing.area is empty:
|   → select "My listing is not in any township"
|
|--------------------------------------------------------------------------
*/



async function enterTownship(page, township) {
  const wanted = String(township ?? "").trim();
  console.log("Township from MIB:", wanted || "(none)");

  const box = page.locator('[da-id="township-input-dropdown"] input[role="combobox"]').first();
  const checkbox = page.getByRole("checkbox", { name: /My listing is not in any township/i }).first();
  const hasBox = await box.waitFor({ state: "visible", timeout: 8000 }).then(() => true).catch(() => false);
  const hasCheckbox = await checkbox.isVisible().catch(() => false);

  // Only an empty township in MIB may become "My listing is not in any township".
  if (!wanted) {
    if (hasCheckbox) await checkbox.check();
    else if (hasBox) throw new Error('Could not find the "My listing is not in any township" checkbox.');
    console.log("✅ No township.");
    return;
  }
  if (!hasBox) {
    throw new Error(`iProperty has no townships for this city, but the listing says "${wanted}". Correct the city, or leave the township empty. Nothing was published.`);
  }

  // iProperty ticks the checkbox by itself after a city is chosen, and that locks the township box.
  if (hasCheckbox && (await checkbox.isChecked().catch(() => false))) await checkbox.uncheck();
  const deadline = Date.now() + 15000;
  while (!(await box.isEnabled().catch(() => false))) {
    if (Date.now() > deadline) throw new Error('The township box stayed locked after unticking "My listing is not in any township".');
    await page.waitForTimeout(300);
  }
  await pickExact(page, "township-input-dropdown", "Township", wanted);
}


/*
|--------------------------------------------------------------------------
| POSTAL CODE
|--------------------------------------------------------------------------
*/

async function enterPostalCode(
  page,
  postalCode
) {
  if (
    postalCode === undefined ||
    postalCode === null ||
    postalCode === ""
  ) {
    throw new Error(
      "Listing is missing postal_code."
    );
  }

  console.log("");

  console.log(
    "Entering Postal Code:",
    postalCode
  );

  const input =
    await findVisible(
      [
        page.locator(
          'input[placeholder="Enter postal code"]'
        ),

        page.locator(
          'input[aria-label="Postal code"]'
        ),
      ],
      10000
    );

  if (!input) {
    throw new Error(
      'Could not find "Postal code" input.'
    );
  }

  await input.scrollIntoViewIfNeeded();

  await input.click();

  await input.fill(
    String(
      postalCode
    )
  );

  console.log(
    "✅ Postal code entered:",
    postalCode
  );

  await page.waitForTimeout(
    PAGE_WAIT_MS
  );
}


/*
|--------------------------------------------------------------------------
| TENURE
|--------------------------------------------------------------------------
*/

async function selectTenure(
  page,
  tenure
) {
  await selectIpropertyDropdown(
    page,
    "Tenure",
    tenure
  );
}


/*
|--------------------------------------------------------------------------
| TITLE TYPE
|--------------------------------------------------------------------------
*/

async function selectIndividualTitle(
  page,
  titleType
) {
  if (!titleType) {
    throw new Error(
      "Listing is missing title_type."
    );
  }

  console.log("");

  console.log(
    "Selecting Title type:",
    titleType
  );

  const title =
    await findVisible(
      [
        page.getByRole(
          "button",
          {
            name:
              titleType,
            exact:
              true,
          }
        ),

        page.getByText(
          titleType,
          {
            exact:
              true,
          }
        ),
      ],
      10000
    );

  if (!title) {
    throw new Error(
      `Could not find "${titleType}" title type.`
    );
  }

  await title.scrollIntoViewIfNeeded();

  await title.click();

  await page.waitForTimeout(
    PAGE_WAIT_MS
  );

  console.log(
    "✅ Title type selected:",
    titleType
  );
}




/*
|--------------------------------------------------------------------------
| LAND TITLE TYPE (all land)
|--------------------------------------------------------------------------
|
| iProperty shows a required "Land title type" row under Title type for
| land listings. Industrial Land maps to the "Industrial" button.
|
*/

async function selectLandTitleType(
  page,
  landTitleType
) {
  console.log("");

  console.log(
    "Selecting Land title type:",
    landTitleType
  );

  const option =
    await findVisible(
      [
        page
          .getByText(
            "Land title type",
            { exact: true }
          )
          .locator(
            `xpath=following::button[normalize-space()="${landTitleType}"][1]`
          ),
      ],
      10000
    );

  if (!option) {
    throw new Error(
      `Could not find "${landTitleType}" land title type.`
    );
  }

  await option.scrollIntoViewIfNeeded();

  await option.click();

  await page.waitForTimeout(
    PAGE_WAIT_MS
  );

  console.log(
    "✅ Land title type selected:",
    landTitleType
  );
}


/*
|--------------------------------------------------------------------------
| CLICK NEXT
|--------------------------------------------------------------------------
*/

async function clickNext(
  page
) {
  console.log("");

  console.log(
    "Looking for Next button..."
  );

  const next =
    await findVisible(
      [
        page.getByRole(
          "button",
          {
            name:
              "Next",
            exact:
              true,
          }
        ),

        page.getByText(
          "Next",
          {
            exact:
              true,
          }
        ),
      ],
      10000
    );

  if (!next) {
    throw new Error(
      'Could not find "Next" button.'
    );
  }

  await next.scrollIntoViewIfNeeded();

  console.log(
    "🖱️ Clicking Next..."
  );

  await next.click();

  await page.waitForTimeout(
    2000
  );

  /*
  | Make sure iProperty really moved on. If the Location page is still
  | showing, a required field was rejected: report what iProperty says.
  */
  const stillOnLocation =
    await page
      .locator(
        'input[placeholder="Search by property name"], input[placeholder="Enter postal code"]'
      )
      .first()
      .waitFor({
        state: "hidden",
        timeout: 8000,
      })
      .then(() => false)
      .catch(() => true);

  if (stillOnLocation) {
    const messages =
      await page
        .locator(
          '[role="alert"], [class*="error" i], [class*="invalid" i]'
        )
        .allInnerTexts()
        .catch(() => []);

    const detail =
      messages
        .map((m) => m.trim())
        .filter(Boolean)
        .slice(0, 5)
        .join(" | ");

    throw new Error(
      `iProperty did not move past the Location page after Next.${
        detail
          ? ` Page says: ${detail}`
          : " Check that every required field is filled."
      }`
    );
  }

  console.log(
    "✅ Next clicked. Location page completed."
  );
}


/*
|--------------------------------------------------------------------------
| MAIN LOCATION HANDLER
|--------------------------------------------------------------------------
*/

export async function handleLocation(
  page,
  listing
) {
  console.log("");

  console.log(
    "================================="
  );

  console.log(
    "IPROPERTY LOCATION"
  );

  console.log(
    "================================="
  );

  /*
  |--------------------------------------------------------------------------
  | VALIDATE LISTING
  |--------------------------------------------------------------------------
  */

  if (!listing) {
    throw new Error(
      "Listing data was not provided to iProperty Location."
    );
  }

  // The exact boxes on iProperty for this listing (land is filed by its land type).
  const on = typeOnIproperty(listing);

  console.log(
    "MIB Listing ID:",
    listing.id
  );

  console.log(
    "Property:",
    listing.title
  );

  console.log(
    "Property Type:",
    on.type
  );

  console.log(
    "Property Sub Type:",
    on.sub
  );

  console.log(
    "Property Unit Type:",
    on.unit
  );

  console.log(
    "State:",
    listing.state
  );

  console.log(
    "City:",
    listing.city
  );

  console.log(
    "Township:",
    listing.area
  );

  console.log(
    "Postal Code:",
    listing.postal_code
  );

  console.log(
    "Tenure:",
    listing.tenure
  );

  console.log(
    "Title Type:",
    listing.title_type
  );

  /*
  |--------------------------------------------------------------------------
  | PROPERTY TITLE
  |--------------------------------------------------------------------------
  */

  const propertyName =
    listing.property_name ||
    listing.title ||
    listing.name;

  if (!propertyName) {
    throw new Error(
      "No property title found in Supabase listing."
    );
  }

  /*
  |--------------------------------------------------------------------------
  | REQUIRED DATA
  |--------------------------------------------------------------------------
  */

  const requiredFields = [
    [
      "property_type",
      on.type,
    ],

    [
      "property_sub_type",
      on.sub,
    ],

    [
      "state",
      listing.state,
    ],

    [
      "city",
      listing.city,
    ],

    [
      "postal_code",
      listing.postal_code,
    ],

    [
      "tenure",
      listing.tenure,
    ],

    [
      "title_type",
      listing.title_type,
    ],
  ];

  if (hasUnitTypeStep(listing)) {
    requiredFields.push([
      "unit_type",
      on.unit,
    ]);
  }

  for (
    const [
      field,
      value,
    ] of requiredFields
  ) {
    if (
      value === undefined ||
      value === null ||
      value === ""
    ) {
      throw new Error(
        `Supabase listing #${listing.id} is missing required field: ${field}`
      );
    }
  }

  /*
  |--------------------------------------------------------------------------
  | WAIT FOR LOCATION PAGE
  |--------------------------------------------------------------------------
  */

  await waitForLocationPage(
    page
  );

  /*
  |--------------------------------------------------------------------------
  | PROPERTY NAME
  |--------------------------------------------------------------------------
  */

  await enterPropertyName(
    page,
    propertyName
  );

  /*
  |--------------------------------------------------------------------------
  | ENTER MANUALLY
  |--------------------------------------------------------------------------
  */

  await clickEnterManually(
    page
  );

  /*
  |--------------------------------------------------------------------------
  | PROPERTY TYPE
  |--------------------------------------------------------------------------
  */

  await selectPropertyType(
    page,
    on.type
  );

  /*
  |--------------------------------------------------------------------------
  | PROPERTY SUB TYPE
  |--------------------------------------------------------------------------
  */

  await selectPropertySubType(
    page,
    on.sub
  );

  /*
  |--------------------------------------------------------------------------
  | PROPERTY UNIT TYPE
  |--------------------------------------------------------------------------
  */

  if (hasUnitTypeStep(listing)) {
    await selectPropertyUnitType(
      page,
      on.unit
    );
  } else {
    console.log(
      "Skipping Property unit type (iProperty has none for this kind of property)."
    );
  }

  /*
  |--------------------------------------------------------------------------
  | STATE
  |--------------------------------------------------------------------------
  */

  await selectState(
    page,
    listing.state
  );

  /*
  |--------------------------------------------------------------------------
  | CITY
  |--------------------------------------------------------------------------
  */

  await enterCity(
    page,
    listing.city
  );

  /*
  |--------------------------------------------------------------------------
  | TOWNSHIP
  |--------------------------------------------------------------------------
  */

  await enterTownship(
    page,
    listing.area
  );

  /*
  |--------------------------------------------------------------------------
  | POSTAL CODE
  |--------------------------------------------------------------------------
  */

  await enterPostalCode(
    page,
    listing.postal_code
  );

  /*
  |--------------------------------------------------------------------------
  | TENURE
  |--------------------------------------------------------------------------
  */

  await selectTenure(
    page,
    listing.tenure
  );

  /*
  |--------------------------------------------------------------------------
  | TITLE TYPE
  |--------------------------------------------------------------------------
  */

  await selectIndividualTitle(
    page,
    listing.title_type
  );

  if (on.landTitle) {
    await selectLandTitleType(
      page,
      on.landTitle
    );
  }

  /*
  |--------------------------------------------------------------------------
  | NEXT
  |--------------------------------------------------------------------------
  */

  await clickNext(
    page
  );

  /*
  |--------------------------------------------------------------------------
  | DONE
  |--------------------------------------------------------------------------
  */

  console.log("");

  console.log(
    "================================="
  );

  console.log(
    "✅ IPROPERTY LOCATION COMPLETED"
  );

  console.log(
    "================================="
  );

  console.log(
    "Property name:",
    propertyName
  );

  console.log(
    "Property type:",
    on.type
  );

  console.log(
    "Property sub type:",
    on.sub
  );

  console.log(
    "Property unit type:",
    on.unit
  );

  console.log(
    "State:",
    listing.state
  );

  console.log(
    "City:",
    listing.city
  );

  console.log(
    "Township:",
    listing.area
  );

  console.log(
    "Postal code:",
    listing.postal_code
  );

  console.log(
    "Tenure:",
    listing.tenure
  );

  console.log(
    "Title type:",
    listing.title_type
  );

  console.log(
    "Next clicked."
  );

  console.log(
    "================================="
  );

  return {
    success:
      true,

    status:
      "location_completed",

    property_name:
      propertyName,

    property_type:
      on.type,

    property_sub_type:
      on.sub,

    property_unit_type:
      on.unit,

    state:
      listing.state,

    city:
      listing.city,

    township:
      listing.area,

    postal_code:
      listing.postal_code,

    tenure:
      listing.tenure,

    title_type:
      listing.title_type,

    url:
      page.url(),
  };
}