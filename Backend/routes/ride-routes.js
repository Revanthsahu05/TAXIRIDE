const express = require('express')
const ridecontroller = require('../controllers/ride-controller')
const router = express.Router()
const auth = require('../middlewares/auth-middleware')
const { body, query } = require('express-validator')
const { mapsAndRideLimiter } = require('../middlewares/rate-limit-middleware')
router.post(
  "/create", mapsAndRideLimiter, auth.auth,
  body("pickup")
    .isString()
    .isLength({ min: 3 })
    .withMessage("invalid pickup location"),
  body("drop")
    .isString()
    .isLength({ min: 3 })
    .withMessage("invalid drop location"),
  body("vechiletype").isString().isIn(["car", "motorcycle", "auto"]).withMessage("invalid vechile type"), ridecontroller.createride
);
router.get(
  "/fare",
  mapsAndRideLimiter,
  auth.auth,
  query("pickup")
    .isString()
    .isLength({ min: 3 })
    .withMessage("invalid pickup location"),
  query("drop")
    .isString()
    .isLength({ min: 3 })
    .withMessage("invalid drop location"),
  ridecontroller.getfare
);

router.get("/active-ride", auth.auth, ridecontroller.getActiveRideUser);
router.get("/active-ride-captain", auth.authcaptain, ridecontroller.getActiveRideCaptain);

router.post("/confirmride", auth.authcaptain, body("rideid").isMongoId().withMessage("invalid ride id"), ridecontroller.confirmride)
router.get("/startride", auth.authcaptain, query("rideid").isMongoId().withMessage('invalid ride id'), query('otp').isLength({ min: 6 }).withMessage('invalid otp'), ridecontroller.startride)
router.post("/completeride", auth.authcaptain, body("rideid").isMongoId().withMessage('invalid ride id'), ridecontroller.completeride)
router.post("/cancelride", auth.auth, body("rideid").isMongoId().withMessage('invalid ride id'), ridecontroller.cancelRide)
router.post("/updatecancel", auth.auth, body("rideid").isMongoId().withMessage("invalid ride id"), ridecontroller.updatecancel)
router.post("/rate-captain", auth.auth, [
  body("rideid").isMongoId().withMessage("Invalid ride ID"),
  body("rating").isFloat({ min: 1, max: 5 }).withMessage("Rating must be between 1 and 5")
], ridecontroller.rateCaptain);
module.exports = router