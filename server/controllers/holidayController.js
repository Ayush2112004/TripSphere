import HolidayPackage from '../models/HolidayPackage.js';

// @desc    Get all holiday packages
// @route   GET /api/holidays
export const getPackages = async (req, res, next) => {
  try {
    const { destination, promo } = req.query;

    const query = {};

    if (destination) {
      query.$or = [
        { destination: new RegExp(destination, 'i') },
        { country: new RegExp(destination, 'i') },
        { title: new RegExp(destination, 'i') },
      ];
    }

    if (promo) {
      query.promoCode = new RegExp(promo, 'i');
    }

    let packages = await HolidayPackage.find(query);

    if (packages.length === 0 && (destination || promo)) {
      packages = await HolidayPackage.find();
    }

    res.json({
      success: true,
      count: packages.length,
      data: packages,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single holiday package by ID
// @route   GET /api/holidays/:id
export const getPackageById = async (req, res, next) => {
  try {
    const pkg = await HolidayPackage.findById(req.params.id);
    if (!pkg) {
      return res.status(404).json({ success: false, message: 'Holiday package not found' });
    }
    res.json({ success: true, data: pkg });
  } catch (error) {
    next(error);
  }
};

