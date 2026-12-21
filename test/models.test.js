const assert = require("node:assert/strict");
const { test } = require("node:test");
const mongoose = require("mongoose");
const { Property } = require("../src/models");

test("property model accepts valid listing data and defaults to pending review", async () => {
  const property = new Property({
    ownerId: new mongoose.Types.ObjectId(),
    title: "Two-bedroom apartment",
    description: "Well-maintained apartment near public transport.",
    listingType: "sale",
    propertyType: "apartment",
    priceMinor: 850000000,
    areaSqft: 1100,
    bedrooms: 2,
    city: "Pune",
  });

  await property.validate();
  assert.equal(property.status, "pending_review");
});

test("property model rejects unsafe monetary values and unsupported categories", async () => {
  const property = new Property({
    ownerId: new mongoose.Types.ObjectId(),
    title: "Two-bedroom apartment",
    description: "Well-maintained apartment near public transport.",
    listingType: "sale",
    propertyType: "vehicle",
    priceMinor: Number.MAX_SAFE_INTEGER + 1,
    areaSqft: 1100,
    city: "Pune",
  });

  await assert.rejects(property.validate(), (error) => {
    assert.ok(error.errors.priceMinor);
    assert.ok(error.errors.propertyType);
    return true;
  });
});

test("property model limits Cloudinary images to three", async () => {
  const property = new Property({
    ownerId: new mongoose.Types.ObjectId(),
    title: "Two-bedroom apartment",
    description: "Well-maintained apartment near public transport.",
    listingType: "sale",
    propertyType: "apartment",
    priceMinor: 850000000,
    areaSqft: 1100,
    city: "Pune",
    images: [1, 2, 3, 4].map((number) => ({
      url: `https://res.cloudinary.com/demo/image/upload/${number}.jpg`,
      publicId: `property-${number}`,
    })),
  });

  await assert.rejects(property.validate(), (error) => {
    assert.ok(error.errors.images);
    return true;
  });
});
