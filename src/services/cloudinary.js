const cloudinary = require("cloudinary").v2;
const {
  cloudinaryApiKey,
  cloudinaryApiSecret,
  cloudinaryCloudName,
} = require("../config");

const isConfigured = Boolean(cloudinaryCloudName && cloudinaryApiKey && cloudinaryApiSecret);

if (isConfigured) {
  cloudinary.config({
    cloud_name: cloudinaryCloudName,
    api_key: cloudinaryApiKey,
    api_secret: cloudinaryApiSecret,
  });
}

function uploadImage(buffer) {
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      { folder: "nila-homes/properties", resource_type: "image" },
      (error, result) => {
        if (error) return reject(error);
        if (!result || !result.secure_url || !result.public_id) {
          return reject(new Error("Cloudinary returned incomplete image details"));
        }
        return resolve({ url: result.secure_url, publicId: result.public_id });
      },
    ).end(buffer);
  });
}

async function uploadImages(files) {
  if (files.length && !isConfigured) {
    throw Object.assign(new Error("Property image uploads are not configured"), { status: 503 });
  }

  const uploaded = [];
  try {
    for (const file of files) {
      uploaded.push(await uploadImage(file.buffer));
    }
    return uploaded;
  } catch (error) {
    await deleteImages(uploaded);
    throw Object.assign(new Error("Cloudinary image upload failed"), { status: 502, cause: error });
  }
}

async function deleteImages(images) {
  await Promise.all(images.map(async ({ publicId }) => {
    try {
      await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
    } catch (error) {
      console.error("Cloudinary image cleanup failed", error);
    }
  }));
}

module.exports = { deleteImages, uploadImages };
